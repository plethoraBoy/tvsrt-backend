import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UsePipes,
  ValidationPipe,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { IsOptional, IsString, IsUUID } from "class-validator";
import type { Request, Response } from "express";
import { OrdersService, type CreateOrderInput } from "./orders.service";
import { CurrentUser, type AuthenticatedUser } from "../common/decorators/current-user.decorator";
import { Permissions } from "../common/decorators/permissions.decorator";
import { RestaurantNetworkOnly } from "../common/decorators/restaurant-network.decorator";
import { PERMISSIONS } from "../common/permissions";
import { scopedBranchId } from "../common/branch-scope";
import { parseInput } from "../floors/floors.validation";
import {
  createSplitsSchema,
  linkTableSchema,
  settleSplitSchema,
  tableIdsQuerySchema,
} from "./orders.schemas";
import { CreateOrderDto, UpdateOrderStatusDto } from "../common/dto/order.dto";
import { parseDateFilter, resolvePagination } from "../common/dto/pagination";

/**
 * Mobile extends the legacy create payload with a client-generated UUID and an
 * in-body idempotency key. Keeping the extension here leaves the shared DTO and
 * all existing web/desktop payloads untouched.
 */
class MobileCreateOrderDto extends CreateOrderDto {
  @IsOptional() @IsUUID() clientId?: string;
  @IsOptional() @IsString() idempotencyKey?: string;
}

// DTO-scoped pipes. Parameter-level (not method-level) pipes avoid validating
// @Param/@CurrentUser arguments against the body DTO.
const createOrderPipe = new ValidationPipe({ whitelist: true, transform: true, expectedType: MobileCreateOrderDto });
const updateStatusPipe = new ValidationPipe({ whitelist: true, transform: true, expectedType: UpdateOrderStatusDto });

@ApiTags("orders")
@ApiBearerAuth()
@Controller("orders")
export class OrdersController {
  constructor(@Inject(OrdersService) private readonly orders: OrdersService) {}

  @Get()
  @ApiOperation({ summary: "List recent orders" })
  @Permissions(PERMISSIONS.orders.view)
  async list(
    @Query("branchId") branchId: string | undefined,
    @Query("status") status: string | undefined,
    @Query("type") type: string | undefined,
    @Query("search") search: string | undefined,
    @Query("orderNumber") orderNumber: string | undefined,
    @Query("from") from: string | undefined,
    @Query("to") to: string | undefined,
    @Query("page") page: string | undefined,
    @Query("pageSize") pageSize: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) response: Response
  ) {
    const pagination = resolvePagination({ page, pageSize });
    const query = {
      branchId: scopedBranchId(user, branchId),
      status,
      type,
      search,
      orderNumber,
      from: parseDateFilter(from, "from"),
      to: parseDateFilter(to, "to"),
      pagination: pagination ?? undefined,
    };
    const [orders, total] = await Promise.all([
      this.orders.list(query),
      pagination ? this.orders.count(query) : Promise.resolve(null),
    ]);
    if (pagination && total !== null) response.setHeader("X-Total-Count", String(total));
    return orders;
  }

  @Get("by-tables")
  @ApiOperation({ summary: "List active orders linked to the given tables" })
  @Permissions(PERMISSIONS.orders.view)
  listByTables(@Query("tableIds") tableIds: string | undefined, @CurrentUser() user: AuthenticatedUser) {
    const ids = (tableIds ?? "").split(",").map((id) => id.trim()).filter(Boolean);
    return this.orders.listOrdersByTables(parseInput(tableIdsQuerySchema, ids), user);
  }

  @Get(":id")
  @Permissions(PERMISSIONS.orders.view)
  async get(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    await this.orders.assertOrderAccess(id, user);
    return this.orders.get(id);
  }

  @Post()
  @ApiOperation({ summary: "Create an order (transactional, idempotent)" })
  @Permissions(PERMISSIONS.orders.create)
  @RestaurantNetworkOnly()
  create(
    @Body(createOrderPipe) body: MobileCreateOrderDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request
  ) {
    const headerKey = request.headers["idempotency-key"];
    const bodyKey = body.idempotencyKey;
    // Header wins; mobile may supply the key in the body (usually == clientId).
    const key = typeof headerKey === "string" && headerKey ? headerKey : typeof bodyKey === "string" && bodyKey ? bodyKey : undefined;
    const scopedBody: CreateOrderInput = {
      ...body,
      branchId: scopedBranchId(user, body.branchId) ?? body.branchId,
    };
    return this.orders.create(scopedBody, user, key, { ip: request.ip, userAgent: request.headers["user-agent"] });
  }

  @Patch(":id/status")
  @Permissions(PERMISSIONS.orders.update)
  @RestaurantNetworkOnly()
  async updateStatus(
    @Param("id") id: string,
    @Body(updateStatusPipe) body: UpdateOrderStatusDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request
  ) {
    await this.orders.assertOrderAccess(id, user);
    if (body.status === "CANCELLED") {
      throw new ForbiddenException("Use the cancel endpoint to cancel an order");
    }
    return this.orders.updateStatus(id, body.status, body.reason, {
      ip: request.ip,
      userAgent: request.headers["user-agent"],
      userId: user?.id,
    });
  }

  @Patch(":id/items/:itemId/status")
  @Permissions(PERMISSIONS.orders.update)
  @RestaurantNetworkOnly()
  async updateItemStatus(
    @Param("id") id: string,
    @Param("itemId") itemId: string,
    @Body() body: { status: string },
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request
  ) {
    await this.orders.assertOrderAccess(id, user);
    return this.orders.updateItemStatus(id, itemId, body.status, {
      userId: user?.id,
      ip: request.ip,
      userAgent: request.headers["user-agent"],
    });
  }

  @Post(":id/cancel")
  @Permissions(PERMISSIONS.orders.cancel)
  @RestaurantNetworkOnly()
  async cancel(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    await this.orders.assertOrderAccess(id, user);
    return this.orders.cancel(id, { ip: request.ip, userAgent: request.headers["user-agent"], userId: user?.id });
  }

  @Post(":id/link-table")
  @ApiOperation({ summary: "Link an existing order to a dining table" })
  @Permissions(PERMISSIONS.orders.update)
  async linkTable(@Param("id") id: string, @Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    await this.orders.assertOrderAccess(id, user);
    return this.orders.linkTable(id, parseInput(linkTableSchema, body), { userId: user?.id });
  }

  @Post(":id/unlink-table")
  @ApiOperation({ summary: "Unlink an order from its dining table" })
  @Permissions(PERMISSIONS.orders.update)
  async unlinkTable(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    await this.orders.assertOrderAccess(id, user);
    return this.orders.unlinkTable(id, { userId: user?.id });
  }

  @Post(":id/transfer-table")
  @ApiOperation({ summary: "Transfer an order to another dining table" })
  @Permissions(PERMISSIONS.orders.update)
  async transferTable(@Param("id") id: string, @Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    await this.orders.assertOrderAccess(id, user);
    const input = parseInput(linkTableSchema, body);
    return this.orders.transferTable(id, input.tableId, { userId: user?.id });
  }

  @Get(":id/splits")
  @ApiOperation({ summary: "Get payable splits for an order" })
  @Permissions(PERMISSIONS.orders.view)
  async getSplits(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    await this.orders.assertOrderAccess(id, user);
    return this.orders.getSplits(id);
  }

  @Post(":id/splits")
  @ApiOperation({ summary: "Split an order into payable splits" })
  @Permissions(PERMISSIONS.orders.update)
  async createSplits(@Param("id") id: string, @Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    await this.orders.assertOrderAccess(id, user);
    return this.orders.createSplits(id, parseInput(createSplitsSchema, body), { userId: user?.id });
  }

  @Post(":id/splits/:splitId/settle")
  @ApiOperation({ summary: "Mark one payable split as settled" })
  @Permissions(PERMISSIONS.orders.update)
  async settleSplit(
    @Param("id") id: string,
    @Param("splitId") splitId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
    @Headers("idempotency-key") idempotencyKey?: string
  ) {
    await this.orders.assertOrderAccess(id, user);
    return this.orders.settleSplit(
      id,
      splitId,
      parseInput(settleSplitSchema, body),
      { userId: user?.id },
      idempotencyKey
    );
  }
}
