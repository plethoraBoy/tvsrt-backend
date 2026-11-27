import "reflect-metadata";
import { ConflictException, ForbiddenException } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { Test, type TestingModule } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AuditModule } from "../src/nest/audit/audit.module.js";
import { assertBranchAccess, scopedBranchId } from "../src/nest/common/branch-scope.js";
import { CommonModule } from "../src/nest/common/common.module.js";
import { IdempotencyService } from "../src/nest/common/idempotency.service.js";
import { D, str } from "../src/nest/common/money.js";
import { RetryableRequestException } from "../src/nest/common/retryable-request.exception.js";
import { orderStockReversalReason, reverseOrderStock } from "../src/lib/stock.js";
import { OrdersModule } from "../src/nest/orders/orders.module.js";
import { OrdersService } from "../src/nest/orders/orders.service.js";
import { PaymentsModule } from "../src/nest/payments/payments.module.js";
import { PaymentsService } from "../src/nest/payments/payments.service.js";
import { PrismaModule } from "../src/nest/prisma/prisma.module.js";
import { PrismaService } from "../src/nest/prisma/prisma.service.js";
import { ReportsModule } from "../src/nest/reports/reports.module.js";
import { ReportsService } from "../src/nest/reports/reports.service.js";

describe("POS hardening regressions", () => {
  let moduleRef: TestingModule;
  let orders: OrdersService;
  let payments: PaymentsService;
  let idempotency: IdempotencyService;
  let reports: ReportsService;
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
        ReportsModule,
      ],
    }).compile();
    orders = moduleRef.get(OrdersService);
    payments = moduleRef.get(PaymentsService);
    idempotency = moduleRef.get(IdempotencyService);
    reports = moduleRef.get(ReportsService);
    prisma = moduleRef.get(PrismaService);
  });

  afterAll(async () => {
    await moduleRef.close();
  });

  it("prices add-ons from the menu catalogue and rejects client-supplied prices", async () => {
    const branch = await prisma.branch.findFirstOrThrow();
    const addon = await prisma.addon.findUniqueOrThrow({ where: { id: "addon-Spicy" } });
    const base = await orders.create(
      { branchId: branch.id, items: [{ menuItemId: "item-4", quantity: 1 }] },
      undefined,
      "harden-addon-base"
    );
    const withAddon = await orders.create(
      {
        branchId: branch.id,
        items: [
          {
            menuItemId: "item-4",
            quantity: 1,
            addons: [{ addonId: addon.id, price: 9999, quantity: 1 }],
          },
        ],
      },
      undefined,
      "harden-addon-server-price"
    );

    // The catalogue price is taxed at the menu rate; the client's 9999 price is ignored.
    expect(D(withAddon.total).minus(base.total).toNumber()).toBeCloseTo(D(addon.price).times("1.05").toNumber(), 2);
    const stored = await prisma.orderItemAddon.findFirstOrThrow({
      where: { orderItem: { orderId: withAddon.id } },
    });
    expect(stored.addonName).toBe(addon.name);
    expect(D(stored.price).toNumber()).toBeCloseTo(D(addon.price).toNumber(), 2);

    await expect(
      orders.create(
        {
          branchId: branch.id,
          items: [{ menuItemId: "item-0", quantity: 1, addons: [{ addonId: addon.id, quantity: 1 }] }],
        },
        undefined,
        "harden-addon-not-available"
      )
    ).rejects.toThrow(/not available/);

    await expect(
      orders.create(
        {
          branchId: branch.id,
          discount: -1,
          items: [{ menuItemId: "item-0", quantity: 1 }],
        },
        undefined,
        "harden-negative-discount"
      )
    ).rejects.toThrow(/cannot be negative/);
  });

  it("rejects insufficient stock atomically and leaves no order behind", async () => {
    const branch = await prisma.branch.findFirstOrThrow();
    const locations = [
      { branchId_ingredientId: { branchId: branch.id, ingredientId: "ing-0" } },
      { branchId_ingredientId: { branchId: branch.id, ingredientId: "ing-1" } },
    ];
    const before = await Promise.all(locations.map((where) => prisma.inventory.findUniqueOrThrow({ where })));
    const orderCountBefore = await prisma.order.count();

    try {
      for (const where of locations) {
        await prisma.inventory.update({ where, data: { quantity: 0 } });
      }
      await expect(
        orders.create(
          { branchId: branch.id, items: [{ menuItemId: "item-4", quantity: 1 }] },
          undefined,
          "harden-insufficient-stock"
        )
      ).rejects.toThrow(/Insufficient stock/);
    } finally {
      for (let index = 0; index < locations.length; index += 1) {
        await prisma.inventory.update({
          where: locations[index],
          data: { quantity: before[index].quantity },
        });
      }
    }

    expect(await prisma.order.count()).toBe(orderCountBefore);
  });

  it("enforces the forward-only workflow, cancel permission route and paid completion", async () => {
    const branch = await prisma.branch.findFirstOrThrow();
    const order = await orders.create(
      { branchId: branch.id, items: [{ menuItemId: "item-0", quantity: 1 }] },
      undefined,
      "harden-state-machine"
    );

    await expect(orders.updateStatus(order.id, "CANCELLED")).rejects.toThrow(/cancel endpoint/);
    await orders.updateStatus(order.id, "ACCEPTED");
    await expect(orders.updateStatus(order.id, "PENDING")).rejects.toThrow(/Cannot change order status/);

    const part = D(order.total).dividedBy(2);
    await payments.record(
      { orderId: order.id, method: "CASH", amount: str(part) },
      "harden-part-payment",
      undefined
    );
    await expect(orders.updateStatus(order.id, "COMPLETED")).rejects.toThrow(/fully paid/);
    await payments.record(
      { orderId: order.id, method: "UPI", amount: str(D(order.total).minus(part)) },
      "harden-final-payment",
      undefined
    );
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("COMPLETED");

    const cancelled = await orders.create(
      { branchId: branch.id, items: [{ menuItemId: "item-0", quantity: 1 }] },
      undefined,
      "harden-cancel-route"
    );
    expect((await orders.cancel(cancelled.id)).status).toBe("CANCELLED");
    expect((await orders.cancel(cancelled.id)).status).toBe("CANCELLED");
  });

  it("keeps a shared table occupied until every active order is settled", async () => {
    const branch = await prisma.branch.findFirstOrThrow();
    const table = await prisma.diningTable.findFirstOrThrow({ where: { floor: { branchId: branch.id } } });
    await prisma.diningTable.update({ where: { id: table.id }, data: { status: "AVAILABLE" } });

    const first = await orders.create(
      { branchId: branch.id, tableId: table.id, items: [{ menuItemId: "item-0", quantity: 1 }] },
      undefined,
      "harden-table-order-1"
    );
    const second = await orders.create(
      { branchId: branch.id, tableId: table.id, items: [{ menuItemId: "item-0", quantity: 1 }] },
      undefined,
      "harden-table-order-2"
    );
    expect((await prisma.diningTable.findUniqueOrThrow({ where: { id: table.id } })).status).toBe("OCCUPIED");

    await payments.record(
      { orderId: first.id, method: "CASH", amount: str(first.total) },
      "harden-table-payment-1",
      undefined
    );
    expect((await prisma.diningTable.findUniqueOrThrow({ where: { id: table.id } })).status).toBe("OCCUPIED");

    await payments.record(
      { orderId: second.id, method: "CASH", amount: str(second.total) },
      "harden-table-payment-2",
      undefined
    );
    expect((await prisma.diningTable.findUniqueOrThrow({ where: { id: table.id } })).status).toBe("AVAILABLE");
  });

  it("rejects invalid payment methods, overpayments and payments on cancelled orders", async () => {
    const branch = await prisma.branch.findFirstOrThrow();
    const order = await orders.create(
      { branchId: branch.id, items: [{ menuItemId: "item-0", quantity: 1 }] },
      undefined,
      "harden-payment-validation"
    );

    await expect(
      payments.record({ orderId: order.id, method: "BITCOIN", amount: str(order.total) }, "harden-bad-method", undefined)
    ).rejects.toThrow(/Invalid payment method/);

    await payments.record(
      { orderId: order.id, method: "CASH", amount: str(order.total) },
      "harden-full-payment",
      undefined
    );
    await expect(
      payments.record({ orderId: order.id, method: "CASH", amount: "1.00" }, "harden-over-payment", undefined)
    ).rejects.toThrow(/exceeds the outstanding/);

    const cancelled = await orders.create(
      { branchId: branch.id, items: [{ menuItemId: "item-0", quantity: 1 }] },
      undefined,
      "harden-cancelled-payment"
    );
    await orders.cancel(cancelled.id);
    await expect(
      payments.record(
        { orderId: cancelled.id, method: "CASH", amount: str(cancelled.total) },
        "harden-cancelled-payment-key",
        undefined
      )
    ).rejects.toThrow(/cancelled order/);
  });

  it("prevents rebuilding split plans after settlement starts", async () => {
    const branch = await prisma.branch.findFirstOrThrow();
    const order = await orders.create(
      { branchId: branch.id, items: [{ menuItemId: "item-0", quantity: 2 }] },
      undefined,
      "harden-split-recreate"
    );
    const plan = await orders.createSplits(order.id, { mode: "EQUAL", splits: [{}, {}] });
    await orders.settleSplit(order.id, plan.splits[0].id, { method: "CASH" }, { userId: null }, "harden-split-settle");

    await expect(orders.createSplits(order.id, { mode: "EQUAL", splits: [{}, {}] })).rejects.toThrow(
      /already has payments/
    );
  });

  it("marks failed idempotency keys as terminal instead of deleting them", async () => {
    const key = `harden-idempotency-failure-${Date.now()}`;
    await expect(
      idempotency.run("tests.hardeningFailure", key, { attempt: 1 }, async () => {
        throw new Error("handler failed");
      })
    ).rejects.toThrow("handler failed");

    await expect(
      idempotency.run("tests.hardeningFailure", key, { attempt: 1 }, async () => ({ ok: true }))
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("enforces branch isolation for non-admin users", () => {
    const cashier = { id: "user-1", branchId: "branch-a", role: { name: "Cashier" } } as any;
    expect(() => assertBranchAccess(cashier, "branch-a")).not.toThrow();
    expect(() => assertBranchAccess(cashier, "branch-b")).toThrow(ForbiddenException);
    expect(scopedBranchId(cashier, "branch-b")).toBe("branch-a");

    const admin = { id: "user-2", branchId: undefined, role: { name: "Super Admin" } } as any;
    expect(scopedBranchId(admin, "branch-b")).toBe("branch-b");
  });

  it("does not expose password hashes in staff reports", async () => {
    const rows = (await reports.staff({})) as Array<Record<string, unknown>>;
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row).not.toHaveProperty("passwordHash");
      expect(row).not.toHaveProperty("refreshToken");
    }
  });

  it("allows a same-key retry after a retryable conflict", async () => {
    const scope = "tests.hardeningRetryable";
    const key = `harden-retryable-${Date.now()}`;
    let attempts = 0;

    await expect(
      idempotency.run(scope, key, { attempt: 1 }, async () => {
        attempts += 1;
        throw new RetryableRequestException("retry the request");
      })
    ).rejects.toThrow("retry the request");

    await expect(
      idempotency.run(scope, key, { attempt: 1 }, async () => {
        attempts += 1;
        return { ok: true };
      })
    ).resolves.toEqual({ value: { ok: true }, replayed: false });
    expect(attempts).toBe(2);
  });

  it("scopes refund listings to the caller's branch without an invalid Prisma filter", async () => {
    const branch = await prisma.branch.findFirstOrThrow();
    const realUser = await prisma.user.findFirstOrThrow();
    const cashier = { id: realUser.id, branchId: branch.id, role: { name: "Cashier" } } as any;
    const otherBranchUser = { id: realUser.id, branchId: "branch-does-not-exist", role: { name: "Cashier" } } as any;
    const order = await orders.create(
      { branchId: branch.id, items: [{ menuItemId: "item-0", quantity: 1 }] },
      undefined,
      `harden-refund-list-order-${Date.now()}`
    );
    await payments.record(
      { orderId: order.id, method: "CASH", amount: str(order.total) },
      `harden-refund-list-payment-${Date.now()}`,
      cashier
    );
    const refund = await payments.refund(
      { orderId: order.id, amount: str(D(order.total).dividedBy(2)), reason: "Hardening regression" },
      cashier,
      `harden-refund-list-refund-${Date.now()}`
    );

    await expect(payments.listRefunds(order.id, cashier)).resolves.toEqual([
      expect.objectContaining({ id: refund.id }),
    ]);
    await expect(payments.listRefunds(order.id, otherBranchUser)).resolves.toEqual([]);
    // Other test files share this SQLite database, so assert containment for the
    // unscoped branch listing instead of depending on global refund counts.
    await expect(payments.listRefunds(undefined, cashier)).resolves.toEqual(
      expect.arrayContaining([expect.objectContaining({ id: refund.id })])
    );
  });

  it("scopes table-order lookups to the caller's branch", async () => {
    const branch = await prisma.branch.findFirstOrThrow();
    const table = await prisma.diningTable.findFirstOrThrow({ where: { floor: { branchId: branch.id } } });
    const order = await orders.create(
      { branchId: branch.id, tableId: table.id, items: [{ menuItemId: "item-0", quantity: 1 }] },
      undefined,
      `harden-table-scope-${Date.now()}`
    );
    const otherBranchUser = { id: "user-other", branchId: "branch-does-not-exist", role: { name: "Cashier" } } as any;

    await expect(orders.listOrdersByTables([table.id], otherBranchUser)).resolves.toEqual([]);
    const visible = await orders.listOrdersByTables([table.id]);
    expect(visible.some((entry) => entry.id === order.id)).toBe(true);
  });

  it("honours the legacy stock-reversal marker for older cancelled orders", async () => {
    const branch = await prisma.branch.findFirstOrThrow();
    const order = await orders.create(
      { branchId: branch.id, items: [{ menuItemId: "item-4", quantity: 1 }] },
      undefined,
      `harden-legacy-stock-${Date.now()}`
    );
    await orders.cancel(order.id);
    const location = { branchId_ingredientId: { branchId: branch.id, ingredientId: "ing-0" } };
    const afterFirstReversal = await prisma.inventory.findUniqueOrThrow({ where: location });

    await prisma.setting.deleteMany({ where: { key: `stock.reversal.v1:${order.id}` } });
    await prisma.stockAdjustment.deleteMany({ where: { reason: orderStockReversalReason(order.id) } });
    await prisma.stockAdjustment.create({
      data: {
        branchId: branch.id,
        ingredientId: "ing-0",
        type: "REVERSAL",
        quantity: "0",
        reason: orderStockReversalReason(order.id),
        userId: null,
      },
    });

    const loaded = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { items: { include: { menuItem: { include: { recipes: { include: { items: true } } } } } } },
    });
    const reversed = await prisma.$transaction((tx) => reverseOrderStock(tx, loaded as any));
    expect(reversed).toBe(false);

    const afterLegacyReversal = await prisma.inventory.findUniqueOrThrow({ where: location });
    expect(afterLegacyReversal.quantity.toString()).toBe(afterFirstReversal.quantity.toString());
  });
});
