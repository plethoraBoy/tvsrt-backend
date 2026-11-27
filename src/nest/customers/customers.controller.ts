import { BadRequestException, Body, Controller, Delete, Get, Inject, Param, Post, Put, Query } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { PrismaService } from "../prisma/prisma.service";
import { D, str } from "../common/money";
import { Permissions } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "../common/permissions";
import { parseBody } from "../common/input-validation";
import { parseDateFilter } from "../common/dto/pagination";
import { customerCreateSchema, customerUpdateSchema, feedbackSchema, loyaltySchema } from "../common/write-schemas";

@ApiTags("customers")
@ApiBearerAuth()
@Controller("customers")
export class CustomersController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @Permissions(PERMISSIONS.customers.view)
  list(@Query("search") search?: string, @Query("updatedSince") updatedSince?: string) {
    const since = parseDateFilter(updatedSince, "updatedSince" as never);
    return this.prisma.customer.findMany({
      where: {
        deletedAt: null,
        ...(search ? { OR: [{ name: { contains: search } }, { phone: { contains: search } }] } : {}),
        ...(since ? { updatedAt: { gt: since } } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
  }

  @Get(":id")
  @Permissions(PERMISSIONS.customers.view)
  get(@Param("id") id: string) {
    return this.prisma.customer.findUnique({ where: { id }, include: { orders: true, feedback: true } });
  }

  @Post()
  @Permissions(PERMISSIONS.customers.manage)
  create(@Body() body: unknown) {
    const input = parseBody(customerCreateSchema, body);
    return this.prisma.customer.create({ data: input as Prisma.CustomerUncheckedCreateInput });
  }

  @Put(":id")
  @Permissions(PERMISSIONS.customers.manage)
  update(@Param("id") id: string, @Body() body: unknown) {
    const input = parseBody(customerUpdateSchema, body);
    return this.prisma.customer.update({ where: { id }, data: input as Prisma.CustomerUncheckedUpdateInput });
  }

  @Delete(":id")
  @Permissions(PERMISSIONS.customers.manage)
  remove(@Param("id") id: string) {
    return this.prisma.customer.update({ where: { id }, data: { deletedAt: new Date() } });
  }

  @Post(":id/loyalty")
  @Permissions(PERMISSIONS.customers.manage)
  async loyalty(@Param("id") id: string, @Body() body: unknown) {
    const input = parseBody(loyaltySchema, body);
    const points = D(input.points);
    if (points.lte(0)) throw new BadRequestException("Loyalty points must be positive");

    // The balance check and decrement happen in one transaction with a
    // conditional update, so concurrent redemptions cannot both spend the same
    // points (TOCTOU) or drive the balance negative.
    return this.prisma.$transaction(async (tx) => {
      const customer = await tx.customer.findFirst({ where: { id, deletedAt: null }, select: { id: true } });
      if (!customer) throw new BadRequestException("Customer not found");
      if (input.orderId) {
        const order = await tx.order.findUnique({ where: { id: input.orderId }, select: { id: true } });
        if (!order) throw new BadRequestException("Order not found");
      }

      const delta = input.type === "EARN" ? points : points.negated();
      if (input.type === "REDEEM") {
        const claimed = await tx.customer.updateMany({
          where: { id, deletedAt: null, loyaltyPoints: { gte: str(points) } },
          data: { loyaltyPoints: { increment: str(delta) } },
        });
        if (claimed.count !== 1) throw new BadRequestException("Insufficient loyalty points");
      } else {
        await tx.customer.update({
          where: { id },
          data: { loyaltyPoints: { increment: str(delta) } },
        });
      }

      await tx.loyaltyTransaction.create({
        data: { customerId: id, points: str(points), type: input.type, orderId: input.orderId ?? null },
      });
      return tx.customer.findUniqueOrThrow({ where: { id } });
    });
  }

  @Post("feedback")
  @Permissions(PERMISSIONS.customers.manage)
  async feedback(@Body() body: unknown) {
    const input = parseBody(feedbackSchema, body);

    if (input.customerId) {
      const customer = await this.prisma.customer.findFirst({
        where: { id: input.customerId, deletedAt: null },
        select: { id: true },
      });
      if (!customer) throw new BadRequestException("Customer not found");
    }
    if (input.orderId) {
      const order = await this.prisma.order.findUnique({ where: { id: input.orderId }, select: { id: true } });
      if (!order) throw new BadRequestException("Order not found");
    }

    return this.prisma.feedback.create({
      data: {
        customerId: input.customerId ?? null,
        orderId: input.orderId ?? null,
        rating: input.rating,
        comment: input.comment,
      },
    });
  }
}
