import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Inject,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { PrismaService } from "../prisma/prisma.service";
import { D, str } from "../common/money";
import { assertBranchAccess, scopedBranchId } from "../common/branch-scope";
import { CurrentUser, type AuthenticatedUser } from "../common/decorators/current-user.decorator";
import { Permissions } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "../common/permissions";
import { parseBody } from "../common/input-validation";
import {
  ingredientCreateSchema,
  ingredientUpdateSchema,
  supplierCreateSchema,
} from "../common/write-schemas";
import { ADMIN_ROLES } from "../common/permissions";
import { IngredientBatchesService } from "./batches.service";
import { ReorderAlertsService } from "./reorder-alerts.service";
import { InventoryStockService } from "./stock.service";

@ApiTags("inventory")
@ApiBearerAuth()
@Controller("ingredients")
export class InventoryController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(IngredientBatchesService) private readonly batches: IngredientBatchesService,
    @Inject(ReorderAlertsService) private readonly alerts: ReorderAlertsService,
    @Inject(InventoryStockService) private readonly stock: InventoryStockService
  ) {}

  private requireBranch(user: AuthenticatedUser | undefined, requested?: string): string {
    const branchId = scopedBranchId(user, requested);
    if (!branchId) throw new BadRequestException("A branchId is required");
    return branchId;
  }

  private asRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  }

  private requestedBranch(value: unknown): string | undefined {
    return this.requestedField(value, "branchId");
  }

  private requestedField(value: unknown, field: string): string | undefined {
    const candidate = this.asRecord(value)[field];
    return typeof candidate === "string" && candidate.trim() ? candidate.trim() : undefined;
  }

  /** Inject the trusted branch and audit actor; client-supplied values never survive. */
  private command(body: unknown, branchId: string, user?: AuthenticatedUser): Record<string, unknown> {
    return { ...this.asRecord(body), branchId, actorId: user?.id };
  }

  private requireAdmin(user: AuthenticatedUser | undefined): void {
    const role = user?.role?.name ?? "";
    if (!ADMIN_ROLES.has(role) && !ADMIN_ROLES.has(role.toUpperCase())) {
      throw new ForbiddenException("Only administrators can change inventory configuration");
    }
  }

  /** Batch IDs are branch-scoped even though the batch table has no user-facing id route. */
  private async assertBatchAccess(id: string, user: AuthenticatedUser | undefined): Promise<void> {
    const batch = await this.prisma.ingredientBatch.findUnique({
      where: { id },
      select: { branchId: true },
    });
    if (!batch) throw new NotFoundException("Ingredient batch not found");
    try {
      assertBranchAccess(user, batch.branchId);
    } catch (error) {
      if (error instanceof ForbiddenException) throw new NotFoundException("Ingredient batch not found");
      throw error;
    }
  }

  @Get()
  @Permissions(PERMISSIONS.inventory.view)
  ingredients() {
    return this.prisma.ingredient.findMany({ include: { inventories: true }, orderBy: { name: "asc" } });
  }

  @Post()
  @Permissions(PERMISSIONS.inventory.manage)
  createIngredient(@Body() body: unknown) {
    const input = parseBody(ingredientCreateSchema, body);
    const data: Prisma.IngredientUncheckedCreateInput = {
      name: input.name,
      nameTa: input.nameTa ?? null,
      unit: input.unit,
      minStock: input.minStock ?? 0,
      costPerUnit: input.costPerUnit ?? 0,
      reorderPoint: input.reorderPoint ?? 0,
      leadTimeDays: input.leadTimeDays ?? 0,
    };
    return this.prisma.ingredient.create({ data });
  }

  @Put(":id")
  @Permissions(PERMISSIONS.inventory.manage)
  updateIngredient(@Param("id") id: string, @Body() body: unknown) {
    const input = parseBody(ingredientUpdateSchema, body);
    return this.prisma.ingredient.update({ where: { id }, data: input as Prisma.IngredientUncheckedUpdateInput });
  }

  @Delete(":id")
  @Permissions(PERMISSIONS.inventory.manage)
  removeIngredient(@Param("id") id: string) {
    return this.prisma.ingredient.delete({ where: { id } });
  }

  @Get("inventory")
  @Permissions(PERMISSIONS.inventory.view)
  inventory(@Query("branchId") branchId: string | undefined, @CurrentUser() user?: AuthenticatedUser) {
    const scoped = scopedBranchId(user, branchId);
    return this.prisma.inventory.findMany({
      where: scoped ? { branchId: scoped } : {},
      include: { ingredient: true, branch: true },
    });
  }

  @Get("reorder/alerts")
  @Permissions(PERMISSIONS.inventory.view)
  reorderAlerts(@Query("branchId") branchId: string | undefined, @CurrentUser() user?: AuthenticatedUser) {
    return this.alerts.list(user, branchId);
  }

  @Post("inventory/adjust")
  @Permissions(PERMISSIONS.inventory.manage)
  adjust(@Body() body: unknown, @CurrentUser() user?: AuthenticatedUser) {
    const branchId = this.requireBranch(
      user,
      typeof body === "object" && body && !Array.isArray(body)
        ? (body as Record<string, unknown>).branchId as string | undefined
        : undefined
    );
    return this.stock.adjustStock(this.command(body, branchId, user));
  }

  @Post("inventory/set")
  @Permissions(PERMISSIONS.inventory.manage)
  setStock(@Body() body: unknown, @CurrentUser() user?: AuthenticatedUser) {
    const branchId = this.requireBranch(
      user,
      typeof body === "object" && body && !Array.isArray(body)
        ? (body as Record<string, unknown>).branchId as string | undefined
        : undefined
    );
    return this.stock.setStock(this.command(body, branchId, user));
  }

  @Get("suppliers")
  @Permissions(PERMISSIONS.inventory.view)
  suppliers() {
    return this.prisma.supplier.findMany();
  }

  @Post("suppliers")
  @Permissions(PERMISSIONS.inventory.manage)
  createSupplier(@Body() body: unknown) {
    const input = parseBody(supplierCreateSchema, body);
    const data: Prisma.SupplierUncheckedCreateInput = {
      name: input.name,
      contact: input.contact ?? null,
      email: input.email ?? null,
      phone: input.phone ?? null,
      address: input.address ?? null,
      leadTimeDays: input.leadTimeDays ?? 0,
    };
    return this.prisma.supplier.create({ data });
  }

  @Get("purchase-orders")
  @Permissions(PERMISSIONS.inventory.view)
  purchaseOrders(@Query("branchId") branchId: string | undefined, @CurrentUser() user?: AuthenticatedUser) {
    const scoped = scopedBranchId(user, branchId);
    return this.prisma.purchaseOrder.findMany({
      where: scoped ? { branchId: scoped } : {},
      include: { supplier: true, items: { include: { ingredient: true } } },
      orderBy: { createdAt: "desc" },
    });
  }

  @Post("purchase-orders")
  @Permissions(PERMISSIONS.inventory.manage)
  createPurchaseOrder(@Body() body: unknown, @CurrentUser() user?: AuthenticatedUser) {
    const branchId = this.requireBranch(
      user,
      typeof body === "object" && body && !Array.isArray(body)
        ? (body as Record<string, unknown>).branchId as string | undefined
        : undefined
    );
    return this.stock.createPurchaseOrder(this.command(body, branchId, user), user?.id);
  }

  @Get("inventory/config/allow-negative")
  @Permissions(PERMISSIONS.inventory.view)
  getAllowNegativeConfig() {
    return this.stock.getConfig();
  }

  @Put("inventory/config/allow-negative")
  @Permissions(PERMISSIONS.settings.manage)
  setAllowNegativeConfig(@Body() body: unknown, @CurrentUser() user?: AuthenticatedUser) {
    this.requireAdmin(user);
    return this.stock.setConfig(body, user?.id);
  }

  /** E2 may call InventoryStockService.deductStockForSale(tx) for in-order atomicity. */
  @Post("inventory/deduct")
  @Permissions(PERMISSIONS.orders.create)
  deductForSale(@Body() body: unknown, @CurrentUser() user?: AuthenticatedUser) {
    const branchId = this.requireBranch(user, this.requestedBranch(body));
    return this.stock.deductStockForSale(this.command(body, branchId, user) as never);
  }

  @Post("inventory/returns/customer")
  @Permissions(PERMISSIONS.orders.update)
  returnCustomerStock(@Body() body: unknown, @CurrentUser() user?: AuthenticatedUser) {
    const branchId = this.requireBranch(user, this.requestedBranch(body));
    return this.stock.returnCustomerStock(this.command(body, branchId, user) as never);
  }

  @Post("inventory/transfer")
  @Permissions(PERMISSIONS.inventory.manage)
  transferStock(@Body() body: unknown, @CurrentUser() user?: AuthenticatedUser) {
    const branchId = this.requireBranch(user, this.requestedBranch(body));
    const destination = this.requestedField(body, "destinationBranchId");
    assertBranchAccess(user, destination);
    return this.stock.transferStock(this.command(body, branchId, user));
  }

  @Post("inventory/reserve")
  @Permissions(PERMISSIONS.inventory.manage)
  reserveStock(@Body() body: unknown, @CurrentUser() user?: AuthenticatedUser) {
    const branchId = this.requireBranch(user, this.requestedBranch(body));
    return this.stock.reserveStock(this.command(body, branchId, user));
  }

  @Post("inventory/reserve/release")
  @Permissions(PERMISSIONS.inventory.manage)
  releaseReservation(@Body() body: unknown, @CurrentUser() user?: AuthenticatedUser) {
    const branchId = this.requireBranch(user, this.requestedBranch(body));
    return this.stock.releaseReservation(this.command(body, branchId, user));
  }

  @Post("inventory/reserve/commit")
  @Permissions(PERMISSIONS.inventory.manage)
  commitReservation(@Body() body: unknown, @CurrentUser() user?: AuthenticatedUser) {
    const branchId = this.requireBranch(user, this.requestedBranch(body));
    return this.stock.commitReservation(this.command(body, branchId, user));
  }

  @Post("inventory/supplier-return")
  @Permissions(PERMISSIONS.inventory.manage)
  returnSupplierStock(@Body() body: unknown, @CurrentUser() user?: AuthenticatedUser) {
    const branchId = this.requireBranch(user, this.requestedBranch(body));
    return this.stock.returnSupplierStock(this.command(body, branchId, user));
  }

  @Get("inventory/reconciliation")
  @Permissions(PERMISSIONS.inventory.view)
  reconciliation(
    @Query("branchId") branchId: string | undefined,
    @Query("ingredientId") ingredientId: string | undefined,
    @CurrentUser() user?: AuthenticatedUser
  ) {
    const scoped = this.requireBranch(user, branchId);
    if (!ingredientId) throw new BadRequestException("ingredientId is required");
    return this.stock.getReconciliation(scoped, ingredientId);
  }

  @Post("inventory/reconcile")
  @Permissions(PERMISSIONS.inventory.manage)
  reconcileStock(@Body() body: unknown, @CurrentUser() user?: AuthenticatedUser) {
    const branchId = this.requireBranch(user, this.requestedBranch(body));
    return this.stock.reconcileStock(this.command(body, branchId, user));
  }

  @Get("inventory/status")
  @Permissions(PERMISSIONS.inventory.view)
  stockStatus(@Query("branchId") branchId: string | undefined, @CurrentUser() user?: AuthenticatedUser) {
    return this.stock.stockStatus(this.requireBranch(user, branchId));
  }

  @Get("inventory/movements")
  @Permissions(PERMISSIONS.inventory.view)
  movementHistory(@Query() query: unknown, @CurrentUser() user?: AuthenticatedUser) {
    const requested = this.requestedBranch(query);
    const branchId = scopedBranchId(user, requested);
    if (!branchId) throw new BadRequestException("A branchId is required");
    return this.stock.movementHistory({ ...(query as object), branchId });
  }

  @Post("purchase-orders/:id/approve")
  @Permissions(PERMISSIONS.inventory.manage)
  approvePurchaseOrder(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentUser() user?: AuthenticatedUser
  ) {
    const branchId = this.requireBranch(user, this.requestedBranch(body));
    return this.stock.approvePurchaseOrder(id, this.command(body, branchId, user), user?.id);
  }

  @Post("purchase-orders/:id/receive")
  @Permissions(PERMISSIONS.inventory.manage)
  receivePurchaseOrder(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentUser() user?: AuthenticatedUser
  ) {
    const branchId = this.requireBranch(user, this.requestedBranch(body));
    return this.stock.receivePurchaseOrder(this.command({ ...this.asRecord(body), purchaseOrderId: id }, branchId, user));
  }

  @Get("suppliers/:id/balance")
  @Permissions(PERMISSIONS.inventory.view)
  supplierBalance(@Param("id") id: string) {
    return this.stock.supplierBalance(id);
  }

  @Post("suppliers/:id/invoices")
  @Permissions(PERMISSIONS.inventory.manage)
  recordSupplierInvoice(@Param("id") id: string, @Body() body: unknown, @CurrentUser() user?: AuthenticatedUser) {
    const branchId = scopedBranchId(user, this.requestedBranch(body)) ?? "";
    return this.stock.recordSupplierDocument(
      this.command({ ...this.asRecord(body), supplierId: id }, branchId, user),
      "INVOICE",
      user?.id
    );
  }

  @Post("suppliers/:id/payments")
  @Permissions(PERMISSIONS.inventory.manage)
  recordSupplierPayment(@Param("id") id: string, @Body() body: unknown, @CurrentUser() user?: AuthenticatedUser) {
    const branchId = scopedBranchId(user, this.requestedBranch(body)) ?? "";
    return this.stock.recordSupplierDocument(
      this.command({ ...this.asRecord(body), supplierId: id }, branchId, user),
      "PAYMENT",
      user?.id
    );
  }

  @Post("batches/:id/write-off")
  @Permissions(PERMISSIONS.inventory.manage)
  async writeOffBatch(@Param("id") id: string, @Body() body: unknown, @CurrentUser() user?: AuthenticatedUser) {
    const batch = await this.prisma.ingredientBatch.findUnique({
      where: { id },
      select: { branchId: true },
    });
    if (!batch) throw new NotFoundException("Ingredient batch not found");
    assertBranchAccess(user, batch.branchId);
    return this.stock.writeOffBatch(this.command({ ...this.asRecord(body), batchId: id }, batch.branchId, user));
  }

  @Post("batches")
  @Permissions(PERMISSIONS.inventory.manage)
  createBatch(@Body() body: unknown, @CurrentUser() user?: AuthenticatedUser) {
    const bodyRecord = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
    const requested = typeof bodyRecord?.branchId === "string" ? bodyRecord.branchId : undefined;
    const branchId = scopedBranchId(user, requested);
    const prepared = branchId && bodyRecord ? { ...bodyRecord, branchId } : body;
    return this.batches.create(prepared);
  }

  @Get("batches/expiring")
  @Permissions(PERMISSIONS.inventory.view)
  expiringBatches(
    @Query("branchId") branchId: string | undefined,
    @Query("days") days: string | undefined,
    @Query("includeExpired") includeExpired: string | undefined,
    @CurrentUser() user?: AuthenticatedUser
  ) {
    return this.batches.expiring({ branchId: scopedBranchId(user, branchId), days, includeExpired });
  }

  @Get("batches")
  @Permissions(PERMISSIONS.inventory.view)
  listBatches(
    @Query("branchId") branchId: string | undefined,
    @Query("ingredientId") ingredientId: string | undefined,
    @Query("includeConsumed") includeConsumed: string | undefined,
    @CurrentUser() user?: AuthenticatedUser
  ) {
    return this.batches.list({ branchId: scopedBranchId(user, branchId), ingredientId, includeConsumed });
  }

  @Get("batches/:id/usage")
  @Permissions(PERMISSIONS.inventory.view)
  async batchUsageHistory(@Param("id") id: string, @CurrentUser() user?: AuthenticatedUser) {
    await this.assertBatchAccess(id, user);
    return this.batches.usageHistory(id);
  }

  @Post("batches/:id/usage")
  @Permissions(PERMISSIONS.inventory.manage)
  async recordBatchUsage(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentUser() user?: AuthenticatedUser
  ) {
    await this.assertBatchAccess(id, user);
    return this.batches.recordUsage(id, body, user?.id);
  }
}
