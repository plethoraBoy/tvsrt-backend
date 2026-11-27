import "reflect-metadata";
import { ConfigModule } from "@nestjs/config";
import { Test, type TestingModule } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AuditModule } from "../src/nest/audit/audit.module.js";
import { CommonModule } from "../src/nest/common/common.module.js";
import { D } from "../src/nest/common/money.js";
import { orderStockReversalReason } from "../src/lib/stock.js";
import { generateOrderNumber } from "../src/lib/order-number.js";
import { OrdersModule } from "../src/nest/orders/orders.module.js";
import { OrdersService } from "../src/nest/orders/orders.service.js";
import { PrismaModule } from "../src/nest/prisma/prisma.module.js";
import { PrismaService } from "../src/nest/prisma/prisma.service.js";

describe("Nest order service", () => {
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

  it("deducts recipe ingredients and replays idempotent requests", async () => {
    const branch = await prisma.branch.findFirstOrThrow();
    const ingredientId = "ing-0";
    const location = { branchId_ingredientId: { branchId: branch.id, ingredientId } };
    const before = await prisma.inventory.findUniqueOrThrow({ where: location });
    const input = {
      branchId: branch.id,
      type: "COUNTER",
      items: [{ menuItemId: "item-4", quantity: 2 }],
    };

    const created = await orders.create(input, undefined, "nest-order-ingredient-1");
    const after = await prisma.inventory.findUniqueOrThrow({ where: location });
    expect(D(before.quantity).minus(after.quantity).toNumber()).toBeCloseTo(0.5, 5);

    const replay = await orders.create(input, undefined, "nest-order-ingredient-1");
    expect(replay.id).toBe(created.id);

    const afterReplay = await prisma.inventory.findUniqueOrThrow({ where: location });
    expect(D(after.quantity).minus(afterReplay.quantity).toNumber()).toBeCloseTo(0, 5);
    expect(D(created.tax).gt(0)).toBe(true);
  });

  it("restores stock exactly once when an order is cancelled", async () => {
    const branch = await prisma.branch.findFirstOrThrow();
    const location = { branchId_ingredientId: { branchId: branch.id, ingredientId: "ing-0" } };
    const before = await prisma.inventory.findUniqueOrThrow({ where: location });

    const order = await orders.create(
      { branchId: branch.id, items: [{ menuItemId: "item-4", quantity: 2 }] },
      undefined,
      "nest-order-stock-reversal"
    );
    const deducted = await prisma.inventory.findUniqueOrThrow({ where: location });
    expect(D(before.quantity).minus(deducted.quantity).toNumber()).toBeCloseTo(0.5, 5);

    await orders.cancel(order.id);
    const restored = await prisma.inventory.findUniqueOrThrow({ where: location });
    expect(D(restored.quantity).minus(before.quantity).toNumber()).toBeCloseTo(0, 5);

    await orders.cancel(order.id);
    const restoredAgain = await prisma.inventory.findUniqueOrThrow({ where: location });
    expect(D(restoredAgain.quantity).minus(restored.quantity).toNumber()).toBeCloseTo(0, 5);
    expect(
      await prisma.stockAdjustment.count({ where: { reason: orderStockReversalReason(order.id) } })
    ).toBe(2);
  });

  it("rejects empty order item lists", async () => {
    const branch = await prisma.branch.findFirstOrThrow();
    await expect(orders.create({ branchId: branch.id, items: [] }, undefined, "nest-order-empty")).rejects.toThrow(
      /At least one item/
    );
  });

  it("generates unique, human-readable order numbers", async () => {
    const branch = await prisma.branch.findFirstOrThrow();
    const first = await orders.create(
      { branchId: branch.id, items: [{ menuItemId: "item-0", quantity: 1 }] },
      undefined,
      "nest-order-number-1"
    );
    const second = await orders.create(
      { branchId: branch.id, items: [{ menuItemId: "item-0", quantity: 1 }] },
      undefined,
      "nest-order-number-2"
    );

    expect(first.orderNumber).toMatch(/^ORD-\d{8}-\d{9}-[0-9A-Z]{5}$/);
    expect(second.orderNumber).not.toBe(first.orderNumber);

    // Even with an identical timestamp, the timestamp + counter + random
    // suffix generator never repeats within a process.
    const fixedTime = new Date("2026-11-21T10:20:30.123Z");
    const generated = new Set(Array.from({ length: 500 }, () => generateOrderNumber(fixedTime)));
    expect(generated.size).toBe(500);
  });

  it("validates item status and the route order id", async () => {
    const branch = await prisma.branch.findFirstOrThrow();
    const first = await orders.create(
      { branchId: branch.id, items: [{ menuItemId: "item-0", quantity: 1 }] },
      undefined,
      "nest-order-item-status-a"
    );
    const second = await orders.create(
      { branchId: branch.id, items: [{ menuItemId: "item-0", quantity: 1 }] },
      undefined,
      "nest-order-item-status-b"
    );
    const itemId = first.items[0].id;

    await expect(orders.updateItemStatus(first.id, itemId, "SURPRISE")).rejects.toThrow(/Invalid order item status/);
    await expect(orders.updateItemStatus(second.id, itemId, "READY")).rejects.toThrow(/not found in order/);

    const updated = await orders.updateItemStatus(first.id, itemId, "PREPARING", { userId: null });
    expect(updated.status).toBe("PREPARING");
    const audit = await prisma.auditLog.findFirst({ where: { entity: "OrderItem", entityId: itemId } });
    expect(audit?.action).toBe("STATUS");
  });
});
