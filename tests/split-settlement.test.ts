import "reflect-metadata";
import { ConfigModule } from "@nestjs/config";
import { Test, type TestingModule } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AuditModule } from "../src/nest/audit/audit.module.js";
import { CommonModule } from "../src/nest/common/common.module.js";
import { D } from "../src/nest/common/money.js";
import { OrdersModule } from "../src/nest/orders/orders.module.js";
import { OrdersService } from "../src/nest/orders/orders.service.js";
import { PrismaModule } from "../src/nest/prisma/prisma.module.js";
import { PrismaService } from "../src/nest/prisma/prisma.service.js";

describe("Split settlement ledger", () => {
  let moduleRef: TestingModule;
  let orders: OrdersService;
  let prisma: PrismaService;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true }), PrismaModule, CommonModule, AuditModule, OrdersModule],
    }).compile();
    orders = moduleRef.get(OrdersService);
    prisma = moduleRef.get(PrismaService);
  });

  afterAll(async () => {
    await moduleRef.close();
  });

  it("writes real, idempotent payments and invoices when all splits settle", async () => {
    const branch = await prisma.branch.findFirstOrThrow();
    const order = await orders.create(
      { branchId: branch.id, items: [{ menuItemId: "item-0", quantity: 2 }] },
      undefined,
      "split-settlement-order"
    );
    const plan = await orders.createSplits(order.id, { mode: "EQUAL", splits: [{}, {}] });
    expect(plan.splits).toHaveLength(2);

    const [first, second] = plan.splits;
    const firstResult = await orders.settleSplit(
      order.id,
      first.id,
      { method: "CASH", reference: "Cash split" },
      { userId: null },
      "split-settle-first"
    );
    const replay = await orders.settleSplit(
      order.id,
      first.id,
      { method: "CASH", reference: "Cash split" },
      { userId: null },
      "split-settle-first"
    );

    expect(firstResult.splits[0].settled).toBe(true);
    expect(replay.splits[0].settled).toBe(true);
    expect(await prisma.payment.count({ where: { orderId: order.id } })).toBe(1);

    // The deterministic fallback key also protects callers that do not send a header.
    await orders.settleSplit(order.id, second.id, { method: "UPI" });
    await orders.settleSplit(order.id, second.id, { method: "UPI" });
    expect(await prisma.payment.count({ where: { orderId: order.id } })).toBe(2);

    const payments = await prisma.payment.findMany({ where: { orderId: order.id } });
    const paid = payments.reduce((sum, payment) => sum.plus(payment.amount), D(0));
    expect(paid.toFixed(2)).toBe(D(order.total).toFixed(2));
    expect(payments.some((payment) => payment.reference?.includes(first.id))).toBe(true);

    const settled = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { invoice: true } });
    expect(settled.status).toBe("COMPLETED");
    expect(settled.invoice).toBeTruthy();
    expect(await prisma.auditLog.count({ where: { entity: "OrderSplit", entityId: order.id } })).toBeGreaterThanOrEqual(3);
  });
});
