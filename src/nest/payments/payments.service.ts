import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { D, str } from "../common/money";
import { PrismaService } from "../prisma/prisma.service";
import { IdempotencyService } from "../common/idempotency.service";
import { AuditService, AuditContext } from "../audit/audit.service";
import { ensureInvoiceForOrder } from "../common/invoice";
import { reverseOrderStock } from "../../lib/stock.js";
import { recomputeTableStatus } from "../../lib/table-status.js";
import { socket } from "../../lib/socket.js";
import type { AuthenticatedUser } from "../common/decorators/current-user.decorator";
import { assertBranchAccess, scopedBranchId } from "../common/branch-scope";

const PAYMENT_METHODS = new Set(["CASH", "UPI", "QR", "CARD", "ONLINE", "BANK_TRANSFER"]);

export interface RecordPaymentInput {
  orderId: string;
  method: string;
  amount?: string | number;
  amountMinor?: number;
  reference?: string;
}

@Injectable()
export class PaymentsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
    @Inject(AuditService) private readonly audit: AuditService
  ) {}

  list(orderId: string) {
    return this.prisma.payment.findMany({ where: { orderId }, orderBy: { createdAt: "asc" } });
  }

  async assertOrderAccess(orderId: string, user: AuthenticatedUser | undefined) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, deletedAt: null },
      select: { branchId: true },
    });
    if (!order) throw new BadRequestException("Order not found");
    assertBranchAccess(user, order.branchId);
  }

  async record(input: RecordPaymentInput, idempotencyKey: string | undefined, user: AuthenticatedUser | undefined, context: AuditContext = {}) {
    const method = String(input.method ?? "").toUpperCase();
    if (!PAYMENT_METHODS.has(method)) throw new BadRequestException("Invalid payment method");
    const amount = input.amountMinor !== undefined ? D(input.amountMinor).dividedBy(100) : D(input.amount ?? 0);
    if (amount.lte(0)) throw new BadRequestException("Payment amount must be positive");
    const normalizedInput: RecordPaymentInput = { ...input, method };

    const result = await this.idempotency.run("payments.record", idempotencyKey, normalizedInput, async () => {
      const payment = await this.prisma.$transaction(async (tx) => {
        // Lock the order row first. Two concurrent payments must not both read
        // the same outstanding balance and each insert a full payment.
        try {
          await tx.order.update({ where: { id: input.orderId }, data: { updatedAt: new Date() } });
        } catch (error) {
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
            throw new BadRequestException("Order not found");
          }
          throw error;
        }
        const order = await tx.order.findUnique({
          where: { id: input.orderId },
          include: { payments: true, invoice: true },
        });
        if (!order) throw new BadRequestException("Order not found");
        if (order.status === "CANCELLED") throw new BadRequestException("Cannot pay a cancelled order");

        const paidBefore = order.payments.reduce((sum, candidate) => sum.plus(candidate.amount), D(0));
        const outstanding = D(order.total).minus(paidBefore);
        if (amount.gt(outstanding.plus("0.01"))) {
          throw new BadRequestException("Payment exceeds the outstanding order amount");
        }

        const created = await tx.payment.create({
          data: {
            orderId: input.orderId,
            method,
            amount: str(amount),
            reference: input.reference ?? null,
            status: "SUCCESS",
          },
        });

        const paid = paidBefore.plus(amount);
        if (paid.gte(D(order.total).minus("0.01"))) {
          await tx.order.update({ where: { id: order.id }, data: { status: "COMPLETED" } });
          await recomputeTableStatus(tx, order.tableId);
          if (!order.invoice) await ensureInvoiceForOrder(tx, order.id);
        }
        return created;
      });
      return payment;
    });

    // Audit and socket work is deliberately outside the idempotency handler:
    // a post-commit side effect must not invalidate a durable idempotency key.
    if (!result.replayed) {
      const order = await this.prisma.order.findUnique({ where: { id: input.orderId } });
      await this.audit.record("PAYMENT", "Order", input.orderId, { method, amount: amount.toNumber() }, { ...context, userId: user?.id });
      if (order?.branchId) socket.io?.to(`branch:${order.branchId}`).emit("order:updated", { id: order.id, status: order.status });
    }
    return result.value;
  }

  async listRefunds(orderId?: string, user?: AuthenticatedUser) {
    const branchId = user ? scopedBranchId(user) : undefined;
    let branchOrderIds: string[] | undefined;
    if (branchId) {
      branchOrderIds = (
        await this.prisma.order.findMany({
          where: { branchId },
          select: { id: true },
        })
      ).map((order) => order.id);
    }

    const where: Prisma.RefundWhereInput = {};
    if (orderId) {
      if (branchOrderIds && !branchOrderIds.includes(orderId)) return [];
      where.orderId = orderId;
    } else if (branchOrderIds) {
      where.orderId = { in: branchOrderIds };
    }

    return this.prisma.refund.findMany({
      where,
      orderBy: { createdAt: "desc" },
    });
  }

  async refund(
    input: { orderId: string; amount: string | number; reason: string },
    user?: AuthenticatedUser,
    idempotencyKey?: string
  ) {
    const amount = D(input.amount);
    if (amount.lte(0)) throw new BadRequestException("Refund amount must be positive");

    const emitTarget: { id: string; branchId: string | null; status: string } = { id: "", branchId: null, status: "" };
    const result = await this.idempotency.run(
      "payments.refund",
      idempotencyKey,
      { input, userId: user?.id ?? null },
      async () => {
        const refund = await this.prisma.$transaction(async (tx) => {
          // Lock the order row so concurrent refunds cannot both pass the
          // outstanding-balance check and both credit the same stock reversal.
          await tx.order.update({ where: { id: input.orderId }, data: { updatedAt: new Date() } });
          const order = await tx.order.findUnique({
            where: { id: input.orderId },
            include: {
              payments: true,
              items: { include: { menuItem: { include: { recipes: { include: { items: true } } } } } },
            },
          });
          if (!order) throw new BadRequestException("Order not found");
          emitTarget.id = order.id;
          emitTarget.branchId = order.branchId;
          emitTarget.status = order.status;

          const paid = order.payments.reduce((sum, payment) => sum.plus(payment.amount), D(0));
          const refundTotal = await tx.refund.aggregate({
            where: { orderId: input.orderId },
            _sum: { amount: true },
          });
          const alreadyRefunded = D(refundTotal._sum.amount ?? 0);
          if (amount.gt(paid.minus(alreadyRefunded))) {
            throw new BadRequestException("Refund exceeds the outstanding paid amount");
          }

          const created = await tx.refund.create({
            data: {
              orderId: input.orderId,
              amount: str(amount),
              reason: input.reason,
              userId: user?.id ?? null,
            },
          });
          if (alreadyRefunded.plus(amount).gte(D(order.total).minus("0.01"))) {
            await reverseOrderStock(tx, order, user?.id);
          }
          return created;
        });

        return refund;
      }
    );
    if (!result.replayed) {
      await this.audit.record(
        "REFUND",
        "Order",
        input.orderId,
        { amount: amount.toNumber(), reason: input.reason },
        { userId: user?.id }
      );
      if (emitTarget.branchId) socket.io?.to(`branch:${emitTarget.branchId}`).emit("order:updated", { id: emitTarget.id, status: emitTarget.status });
    }
    return result.value;
  }

  taxConfigs() {
    return this.prisma.taxConfig.findMany();
  }

  discounts() {
    return this.prisma.discount.findMany();
  }

  createTaxConfig(data: Record<string, unknown>) {
    return this.prisma.taxConfig.create({ data: data as any });
  }

  updateTaxConfig(id: string, data: Record<string, unknown>) {
    return this.prisma.taxConfig.update({ where: { id }, data: data as any });
  }

  createDiscount(data: Record<string, unknown>) {
    return this.prisma.discount.create({ data: data as any });
  }
}
