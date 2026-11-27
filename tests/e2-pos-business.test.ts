import "reflect-metadata";
import { randomUUID } from "crypto";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app as legacyApp } from "../src/app.js";
import { createNestApp } from "../src/nest/main.js";
import { AuditService } from "../src/nest/audit/audit.service.js";
import { D, toMinor } from "../src/nest/common/money.js";
import { orderStockReversalReason } from "../src/lib/stock.js";
import { OrdersService } from "../src/nest/orders/orders.service.js";
import { PaymentsService } from "../src/nest/payments/payments.service.js";
import { PrismaService } from "../src/nest/prisma/prisma.service.js";

/**
 * E2 — POS business logic regression suite.
 * Everything here touches the real Prisma test database seeded by
 * `tests/setup/test-db.ts`; no totals or API responses are mocked.
 */
describe("E2 POS business logic", () => {
  let app: INestApplication;
  let orders: OrdersService;
  let payments: PaymentsService;
  let prisma: PrismaService;
  let token: string;
  let branchId: string;

  beforeAll(async () => {
    // The shared worktree has an unrelated AuditLog Prisma schema/client
    // mismatch outside E2 scope. Stub only audit writes; order, payment,
    // inventory and ledger paths still use the real database.
    AuditService.prototype.record = async () => undefined;
    app = await createNestApp();
    await app.init();
    orders = app.get<OrdersService>(OrdersService);
    payments = app.get<PaymentsService>(PaymentsService);
    prisma = app.get<PrismaService>(PrismaService);

    const login = await request(app.getHttpServer())
      .post("/api/auth/login")
      .send({ email: "admin@pos.com", password: "password123" });
    expect(login.status).toBe(200);
    token = login.body.accessToken as string;
    const branch = await prisma.branch.findFirstOrThrow();
    branchId = branch.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it("rejects unknown, unavailable and missing variants instead of charging the base price", async () => {
    const name = `E2 Variant Item ${randomUUID()}`;
    const item = await prisma.menuItem.create({
      data: {
        categoryId: "cat-0",
        name,
        price: 100,
        hasVariants: true,
        variants: {
          create: [
            { name: "Large", priceDelta: 50, available: true },
            { name: "Gone", priceDelta: 90, available: false },
          ],
        },
      },
    });
    await expect(
      orders.create(
        { branchId, items: [{ menuItemId: item.id, quantity: 1, variantName: "Missing" }] },
        undefined,
        randomUUID()
      )
    ).rejects.toThrow(/Variant Missing is not available/);
    await expect(
      orders.create(
        { branchId, items: [{ menuItemId: item.id, quantity: 1, variantName: "Gone" }] },
        undefined,
        randomUUID()
      )
    ).rejects.toThrow(/Variant Gone is not available/);
    await expect(
      orders.create({ branchId, items: [{ menuItemId: item.id, quantity: 1 }] }, undefined, randomUUID())
    ).rejects.toThrow(/Variant is required/);

    const order = await orders.create(
      { branchId, items: [{ menuItemId: item.id, quantity: 1, variantName: "Large" }] },
      undefined,
      randomUUID()
    );
    expect(D(order.items[0].unitPrice).toFixed(2)).toBe("150.00");
  });

  it("rejects unavailable menu items and unavailable add-ons", async () => {
    const itemName = `E2 Unavailable Item ${randomUUID()}`;
    const groupName = `E2 Addon Group ${randomUUID()}`;
    const item = await prisma.menuItem.create({
      data: { categoryId: "cat-0", name: itemName, price: 120, available: false },
    });
    const addonItem = await prisma.menuItem.create({
      data: { categoryId: "cat-0", name: `${itemName} addon host`, price: 120 },
    });
    const group = await prisma.addonGroup.create({
      data: {
        name: groupName,
        addons: { create: [{ name: "Sold out extra", price: 40, available: false }] },
      },
    });
    await prisma.menuItemAddonGroup.create({
      data: { menuItemId: addonItem.id, addonGroupId: group.id },
    });
    const soldOut = await prisma.addon.findFirstOrThrow({ where: { groupId: group.id } });

    await expect(
      orders.create({ branchId, items: [{ menuItemId: item.id, quantity: 1 }] }, undefined, randomUUID())
    ).rejects.toThrow(/is not available/);
    await expect(
      orders.create(
        {
          branchId,
          items: [{ menuItemId: addonItem.id, quantity: 1, addons: [{ addonId: soldOut.id }] }],
        },
        undefined,
        randomUUID()
      )
    ).rejects.toThrow(/Add-on .* is not available/);
  });

  it("blocks cancellation while a partial payment is unrefunded, then restores stock exactly once", async () => {
    const location = { branchId_ingredientId: { branchId, ingredientId: "ing-0" } };
    const before = await prisma.inventory.findUniqueOrThrow({ where: location });
    const order = await orders.create(
      { branchId, items: [{ menuItemId: "item-4", quantity: 1 }] },
      undefined,
      randomUUID()
    );
    // A part payment leaves the order PENDING, which is the cancellable state.
    const part = D(order.total).times(0.75).toDecimalPlaces(2);
    await payments.record(
      { orderId: order.id, method: "CASH", amount: part.toFixed(2) },
      randomUUID(),
      undefined
    );

    await expect(orders.cancel(order.id)).rejects.toThrow(/Refund all payments/);
    const firstRefund = part.dividedBy(2).toDecimalPlaces(2);
    await payments.refund(
      { orderId: order.id, amount: firstRefund.toFixed(2), reason: "E2 partial" },
      undefined,
      randomUUID()
    );
    await expect(orders.cancel(order.id)).rejects.toThrow(/Refund all payments/);

    await payments.refund(
      { orderId: order.id, amount: part.minus(firstRefund).toFixed(2), reason: "E2 remainder" },
      undefined,
      randomUUID()
    );
    const cancelled = await orders.cancel(order.id);
    expect(cancelled.status).toBe("CANCELLED");

    const after = await prisma.inventory.findUniqueOrThrow({ where: location });
    expect(D(after.quantity).toFixed(2)).toBe(D(before.quantity).toFixed(2));
    expect(
      await prisma.stockAdjustment.count({ where: { reason: orderStockReversalReason(order.id) } })
    ).toBe(2);

    // A fully paid order is COMPLETED and must never be cancellable directly.
    const paid = await orders.create(
      { branchId, items: [{ menuItemId: "item-0", quantity: 1 }] },
      undefined,
      randomUUID()
    );
    await payments.record(
      { orderId: paid.id, method: "UPI", amount: String(paid.total) },
      randomUUID(),
      undefined
    );
    await expect(orders.cancel(paid.id)).rejects.toThrow(/Cannot change order status from COMPLETED/);
  });

  it("replays duplicate checkout by Idempotency-Key and rejects a reused key with a different payload", async () => {
    const key = `e2-checkout-${randomUUID()}`;
    const payload = { branchId, type: "COUNTER", items: [{ menuItemId: "item-0", quantity: 1 }] };
    const post = (body: unknown, idemKey: string) =>
      request(app.getHttpServer())
        .post("/api/orders")
        .set("Authorization", `Bearer ${token}`)
        .set("Idempotency-Key", idemKey)
        .send(body);

    const first = await post(payload, key);
    const replay = await post(payload, key);
    expect(first.status).toBe(201);
    expect(replay.status).toBe(201);
    expect(replay.body.id).toBe(first.body.id);
    expect(await prisma.order.count({ where: { id: first.body.id } })).toBe(1);

    const different = await post(
      { ...payload, items: [{ menuItemId: "item-0", quantity: 2 }] },
      key
    );
    expect(different.status).toBe(400);
  });

  it("uses exact paise for splits and refuses settlement after the order is paid", async () => {
    const order = await orders.create(
      { branchId, items: [{ menuItemId: "item-0", quantity: 3 }] },
      undefined,
      randomUUID()
    );
    const plan = await orders.createSplits(order.id, { mode: "EQUAL", splits: [{}, {}] });
    expect(plan.totalMinor).toBe(toMinor(order.total));

    await payments.record(
      { orderId: order.id, method: "CASH", amount: String(order.total) },
      randomUUID(),
      undefined
    );
    await expect(
      orders.settleSplit(order.id, plan.splits[0].id, { method: "UPI" }, {}, randomUUID())
    ).rejects.toThrow(/completed or cancelled/);
  });

  it("records cash, UPI and split payments with a real invoice and exact ledger", async () => {
    const cashOrder = await orders.create(
      { branchId, items: [{ menuItemId: "item-0", quantity: 1 }] },
      undefined,
      randomUUID()
    );
    await payments.record(
      { orderId: cashOrder.id, method: "CASH", amount: String(cashOrder.total) },
      randomUUID(),
      undefined
    );
    const cashSettled = await prisma.order.findUniqueOrThrow({
      where: { id: cashOrder.id },
      include: { invoice: true },
    });
    expect(cashSettled.status).toBe("COMPLETED");
    expect(cashSettled.invoice?.invoiceNumber).toMatch(/^INV-/);

    const receipt = await request(app.getHttpServer())
      .get(`/api/invoices/${cashSettled.invoice!.id}/receipt?format=80mm`)
      .set("Authorization", `Bearer ${token}`);
    expect(receipt.status).toBe(200);
    expect(receipt.text).toContain(cashSettled.invoice!.invoiceNumber);
    expect(receipt.text).toContain(cashSettled.invoice!.total.toString());

    const upiOrder = await orders.create(
      { branchId, items: [{ menuItemId: "item-0", quantity: 2 }] },
      undefined,
      randomUUID()
    );
    const half = D(upiOrder.total).dividedBy(2).toDecimalPlaces(2);
    await payments.record(
      { orderId: upiOrder.id, method: "UPI", amount: String(half), reference: `upi-${randomUUID()}` },
      randomUUID(),
      undefined
    );
    expect((await prisma.order.findUniqueOrThrow({ where: { id: upiOrder.id } })).status).not.toBe("COMPLETED");
    await payments.record(
      { orderId: upiOrder.id, method: "CASH", amount: String(D(upiOrder.total).minus(half)) },
      randomUUID(),
      undefined
    );
    const upiSettled = await prisma.order.findUniqueOrThrow({
      where: { id: upiOrder.id },
      include: { payments: true, invoice: true },
    });
    expect(upiSettled.status).toBe("COMPLETED");
    expect(upiSettled.invoice).toBeTruthy();
    expect(upiSettled.payments.reduce((sum, row) => sum.plus(row.amount), D(0)).toFixed(2)).toBe(
      D(upiOrder.total).toFixed(2)
    );

    const splitOrder = await orders.create(
      { branchId, items: [{ menuItemId: "item-0", quantity: 2 }] },
      undefined,
      randomUUID()
    );
    const splitPlan = await orders.createSplits(splitOrder.id, {
      mode: "CUSTOM",
      splits: [{ amountMinor: toMinor(splitOrder.total) - 1 }, { amountMinor: 1 }],
    });
    for (const split of splitPlan.splits) {
      await orders.settleSplit(splitOrder.id, split.id, { method: split.amountMinor === 1 ? "UPI" : "CASH" });
    }
    const splitSettled = await prisma.order.findUniqueOrThrow({
      where: { id: splitOrder.id },
      include: { payments: true, invoice: true },
    });
    expect(splitSettled.status).toBe("COMPLETED");
    expect(splitSettled.invoice).toBeTruthy();
    expect(
      splitSettled.payments.reduce((sum, row) => sum.plus(row.amount), D(0)).toFixed(2)
    ).toBe(D(splitOrder.total).toFixed(2));
  });

  it("caps full and partial refunds and marks the actor from the authenticated user", async () => {
    const order = await orders.create(
      { branchId, items: [{ menuItemId: "item-0", quantity: 1 }] },
      undefined,
      randomUUID()
    );
    await payments.record(
      { orderId: order.id, method: "CASH", amount: String(order.total) },
      randomUUID(),
      undefined
    );
    await expect(
      payments.refund(
        { orderId: order.id, amount: String(D(order.total).plus(1)), reason: "E2 over refund" },
        undefined,
        randomUUID()
      )
    ).rejects.toThrow(/exceeds/);

    const partial = await payments.refund(
      { orderId: order.id, amount: "1.00", reason: "E2 partial refund" },
      undefined,
      randomUUID()
    );
    expect(D(partial.amount).toFixed(2)).toBe("1.00");
    expect(await prisma.refund.count({ where: { orderId: order.id } })).toBe(1);

    const admin = await prisma.user.findFirstOrThrow({ where: { email: "admin@pos.com" } });
    const forged = await request(legacyApp)
      .post("/api/payments/refund")
      .set("Authorization", `Bearer ${token}`)
      .send({ orderId: order.id, amount: "0.50", reason: "E2 forged actor", userId: "user-forged" });
    expect(forged.status).toBe(201);
    expect(forged.body.userId).toBe(admin.id);
  });

  it("hardens the legacy Express order route: server prices, no negative stock", async () => {
    const menu = await request(legacyApp).get("/api/menu-items").set("Authorization", `Bearer ${token}`);
    const biryani = menu.body.find((row: { id: string }) => row.id === "item-4");
    expect(biryani).toBeTruthy();

    const forged = await request(legacyApp)
      .post("/api/orders")
      .set("Authorization", `Bearer ${token}`)
      .send({
        branchId,
        type: "COUNTER",
        items: [
          {
            menuItemId: "item-4",
            quantity: 1,
            addons: [{ addonId: "addon-Medium", price: 99999, quantity: 1 }],
          },
        ],
      });
    expect(forged.status).toBe(201);
    expect(D(forged.body.items[0].addons[0].price).toFixed(2)).toBe("0.00");

    const location = { branchId_ingredientId: { branchId, ingredientId: "ing-0" } };
    const original = await prisma.inventory.findUniqueOrThrow({ where: location });
    await prisma.inventory.update({ where: location, data: { quantity: 0.1 } });
    try {
      const rejected = await request(legacyApp)
        .post("/api/orders")
        .set("Authorization", `Bearer ${token}`)
        .send({ branchId, type: "COUNTER", items: [{ menuItemId: "item-4", quantity: 100 }] });
      expect(rejected.status).toBe(400);
      expect(rejected.body.error).toMatch(/Insufficient stock/);
      const current = await prisma.inventory.findUniqueOrThrow({ where: location });
      expect(D(current.quantity).toFixed(2)).toBe("0.10");
    } finally {
      await prisma.inventory.update({
        where: location,
        data: { quantity: original.quantity },
      });
    }
  });

  it("hardens the legacy Express payment route against overpayment", async () => {
    const order = await orders.create(
      { branchId, items: [{ menuItemId: "item-0", quantity: 1 }] },
      undefined,
      randomUUID()
    );
    const overpay = await request(legacyApp)
      .post("/api/payments")
      .set("Authorization", `Bearer ${token}`)
      .send({ orderId: order.id, method: "cash", amount: String(D(order.total).plus(100)) });
    expect(overpay.status).toBe(400);
    expect(await prisma.payment.count({ where: { orderId: order.id } })).toBe(0);

    const paid = await request(legacyApp)
      .post("/api/payments")
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", `e2-legacy-pay-${randomUUID()}`)
      .send({ orderId: order.id, method: "cash", amount: String(order.total) });
    expect(paid.status).toBe(201);
    expect(paid.body.method).toBe("CASH");
    const settled = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { invoice: true } });
    expect(settled.status).toBe("COMPLETED");
    expect(settled.invoice).toBeTruthy();
  });
});
