import "reflect-metadata";
import { randomUUID } from "crypto";
import { ConfigModule } from "@nestjs/config";
import { Test, type TestingModule } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AuditModule } from "../src/nest/audit/audit.module.js";
import { CommonModule } from "../src/nest/common/common.module.js";
import { D, str } from "../src/nest/common/money.js";
import { orderStockReversalReason } from "../src/lib/stock.js";
import { OrdersModule } from "../src/nest/orders/orders.module.js";
import { OrdersService } from "../src/nest/orders/orders.service.js";
import { PaymentsModule } from "../src/nest/payments/payments.module.js";
import { PaymentsService } from "../src/nest/payments/payments.service.js";
import { PrismaModule } from "../src/nest/prisma/prisma.module.js";
import { PrismaService } from "../src/nest/prisma/prisma.service.js";

const KEYS = {
  payment: randomUUID(),
  refundStockPayment: randomUUID(),
  partPayment1: randomUUID(),
  partPayment2: randomUUID(),
  overRefundPayment: randomUUID(),
  overRefund: randomUUID(),
  refundIdempotencyPayment: randomUUID(),
  refundIdempotency: randomUUID(),
};

describe("Nest payment service", () => {
  let moduleRef: TestingModule;
  let orders: OrdersService;
  let payments: PaymentsService;
  let prisma: PrismaService;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true }),
        PrismaModule,
        CommonModule,
        AuditModule,
        OrdersModule,
        PaymentsModule,
      ],
    }).compile();
    orders = moduleRef.get(OrdersService);
    payments = moduleRef.get(PaymentsService);
    prisma = moduleRef.get(PrismaService);
  });

  afterAll(async () => {
    await moduleRef.close();
  });

  it("records a payment idempotently, completes the order and creates an invoice", async () => {
    const branch = await prisma.branch.findFirstOrThrow();
    const order = await orders.create(
      { branchId: branch.id, items: [{ menuItemId: "item-0", quantity: 1 }] },
      undefined,
      "nest-payment-order"
    );
    const payload = {
      orderId: order.id,
      method: "CASH",
      amount: str(order.total),
    };

    const first = await payments.record(payload, KEYS.payment, undefined);
    const replay = await payments.record(payload, KEYS.payment, undefined);
    expect(replay.id).toBe(first.id);
    expect(await prisma.payment.count({ where: { orderId: order.id } })).toBe(1);

    const settled = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { invoice: true } });
    expect(settled.status).toBe("COMPLETED");
    expect(settled.invoice).toBeTruthy();
    expect(settled.invoice?.igst).toBeTruthy();
  });

  it("restores stock on a full refund without double-crediting repeat refunds", async () => {
    const branch = await prisma.branch.findFirstOrThrow();
    const location = { branchId_ingredientId: { branchId: branch.id, ingredientId: "ing-0" } };
    const before = await prisma.inventory.findUniqueOrThrow({ where: location });

    const order = await orders.create(
      { branchId: branch.id, items: [{ menuItemId: "item-4", quantity: 1 }] },
      undefined,
      "nest-refund-stock-order"
    );
    await payments.record(
      { orderId: order.id, method: "CASH", amount: str(order.total) },
      KEYS.refundStockPayment,
      undefined
    );
    const deducted = await prisma.inventory.findUniqueOrThrow({ where: location });
    expect(D(before.quantity).minus(deducted.quantity).toNumber()).toBeCloseTo(0.25, 5);

    const amount = str(order.total);
    await payments.refund({ orderId: order.id, amount, reason: "Test full refund" });
    const restored = await prisma.inventory.findUniqueOrThrow({ where: location });
    expect(D(restored.quantity).minus(before.quantity).toNumber()).toBeCloseTo(0, 5);

    await expect(
      payments.refund({ orderId: order.id, amount, reason: "Repeat full refund" })
    ).rejects.toThrow("Refund exceeds the outstanding paid amount");
    const restoredAgain = await prisma.inventory.findUniqueOrThrow({ where: location });
    expect(D(restoredAgain.quantity).minus(restored.quantity).toNumber()).toBeCloseTo(0, 5);
    expect(
      await prisma.stockAdjustment.count({ where: { reason: orderStockReversalReason(order.id) } })
    ).toBe(2);
    expect(await prisma.refund.count({ where: { orderId: order.id } })).toBe(1);
  });

  it("does not complete an order after the first of two part payments", async () => {
    const branch = await prisma.branch.findFirstOrThrow();
    const order = await orders.create(
      { branchId: branch.id, items: [{ menuItemId: "item-0", quantity: 1 }] },
      undefined,
      "nest-part-payment-order"
    );
    const half = D(order.total).dividedBy(2).toDecimalPlaces(2);

    await payments.record(
      { orderId: order.id, method: "CASH", amount: str(half) },
      KEYS.partPayment1,
      undefined
    );
    const afterFirst = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { invoice: true },
    });
    expect(afterFirst.status).not.toBe("COMPLETED");
    expect(afterFirst.invoice).toBeNull();

    await payments.record(
      { orderId: order.id, method: "UPI", amount: str(D(order.total).minus(half)) },
      KEYS.partPayment2,
      undefined
    );
    const afterSecond = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { invoice: true },
    });
    expect(afterSecond.status).toBe("COMPLETED");
    expect(afterSecond.invoice).toBeTruthy();
  });

  it("rejects a refund larger than the amount actually paid", async () => {
    const branch = await prisma.branch.findFirstOrThrow();
    const order = await orders.create(
      { branchId: branch.id, items: [{ menuItemId: "item-0", quantity: 1 }] },
      undefined,
      "nest-over-refund-order"
    );
    await payments.record(
      { orderId: order.id, method: "CASH", amount: str(D(order.total).dividedBy(2)) },
      KEYS.overRefundPayment,
      undefined
    );

    await expect(
      payments.refund(
        { orderId: order.id, amount: str(D(order.total)), reason: "Over refund" },
        undefined,
        KEYS.overRefund
      )
    ).rejects.toThrow("Refund exceeds the outstanding paid amount");
    expect(await prisma.refund.count({ where: { orderId: order.id } })).toBe(0);
  });

  it("replays a refund with the same Idempotency-Key without creating a second refund", async () => {
    const branch = await prisma.branch.findFirstOrThrow();
    const order = await orders.create(
      { branchId: branch.id, items: [{ menuItemId: "item-0", quantity: 1 }] },
      undefined,
      "nest-refund-idempotency-order"
    );
    await payments.record(
      { orderId: order.id, method: "CASH", amount: str(order.total) },
      KEYS.refundIdempotencyPayment,
      undefined
    );
    const payload = { orderId: order.id, amount: str(order.total), reason: "Idempotent refund" };

    const first = await payments.refund(payload, undefined, KEYS.refundIdempotency);
    const replay = await payments.refund(payload, undefined, KEYS.refundIdempotency);

    expect(replay.id).toBe(first.id);
    expect(await prisma.refund.count({ where: { orderId: order.id } })).toBe(1);
  });
});
