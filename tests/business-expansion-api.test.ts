import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createNestApp } from "../src/nest/main.js";
import { PrismaService } from "../src/nest/prisma/prisma.service.js";

const stamp = String(Date.now());
const settingKey = `exp.settings.${stamp}`;
const adminDraftKey = `exp-admin-${stamp}`;
const managerDraftKey = `exp-manager-${stamp}`;

describe("business expansion endpoints", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let token: string;
  let branchId: string;
  let menuItemId: string;
  let wasteIngredientId: string | undefined;
  let wasteBatchId: string | undefined;
  let recipeId: string | undefined;
  let stationId: string | undefined;
  let customerId: string | undefined;
  const orderIds: string[] = [];

  const auth = () => ({ Authorization: `Bearer ${token}` });

  beforeAll(async () => {
    app = await createNestApp({ initSocketServer: false });
    await app.init();
    prisma = app.get(PrismaService);

    const login = await request(app.getHttpServer())
      .post("/api/auth/login")
      .send({ email: "admin@pos.com", password: "password123" });
    expect(login.status).toBe(200);
    token = login.body.accessToken as string;

    branchId = (await prisma.branch.findFirstOrThrow()).id;
    menuItemId = (await prisma.menuItem.findFirstOrThrow()).id;
  });

  afterAll(async () => {
    if (orderIds.length) {
      await prisma.payment.deleteMany({ where: { orderId: { in: orderIds } } });
      await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    }
    if (customerId) await prisma.customer.deleteMany({ where: { id: customerId } });
    if (recipeId) await prisma.recipe.deleteMany({ where: { id: recipeId } });
    if (stationId) await prisma.kitchenStation.deleteMany({ where: { id: stationId } });
    await prisma.setting.deleteMany({ where: { key: settingKey } });
    await prisma.posDraft.deleteMany({ where: { key: { in: [adminDraftKey, managerDraftKey] } } });
    if (wasteBatchId) {
      await prisma.batchUsage.deleteMany({ where: { batchId: wasteBatchId } });
      await prisma.stockAdjustment.deleteMany({ where: { ingredientId: wasteIngredientId } });
      await prisma.wasteRecord.deleteMany({ where: { ingredientId: wasteIngredientId } });
      await prisma.ingredientBatch.deleteMany({ where: { id: wasteBatchId } });
    }
    if (wasteIngredientId) {
      await prisma.inventory.deleteMany({ where: { ingredientId: wasteIngredientId } });
      await prisma.ingredient.deleteMany({ where: { id: wasteIngredientId } });
    }
    await prisma.loyaltyProgramConfig.updateMany({
      data: { earnRate: "0.02", redeemRate: "1", minRedeemPoints: 100, expiryDays: 365, active: true },
    });
    await app.close();
  });

  it("creates, reads, updates and deletes recipes with estimated cost", async () => {
    const created = await request(app.getHttpServer())
      .post("/api/recipes")
      .set(auth())
      .send({
        menuItemId,
        name: "Expansion test recipe",
        items: [
          { ingredientId: "ing-0", quantity: "0.5", unit: "kg" },
          { ingredientId: "ing-1", quantity: 2, unit: "kg" },
        ],
      });
    expect(created.status).toBe(201);
    expect(created.body.estimatedCost).toBe("220.00");
    recipeId = created.body.id as string;

    const list = await request(app.getHttpServer()).get("/api/recipes").set(auth());
    expect(list.status).toBe(200);
    expect(list.body.some((row: { id: string }) => row.id === recipeId)).toBe(true);

    const got = await request(app.getHttpServer()).get(`/api/recipes/${recipeId}`).set(auth());
    expect(got.status).toBe(200);
    expect(got.body.items).toHaveLength(2);

    const updated = await request(app.getHttpServer())
      .put(`/api/recipes/${recipeId}`)
      .set(auth())
      .send({ items: [{ ingredientId: "ing-0", quantity: 1, unit: "kg" }] });
    expect(updated.status).toBe(200);
    expect(updated.body.estimatedCost).toBe("200.00");

    const removed = await request(app.getHttpServer()).delete(`/api/recipes/${recipeId}`).set(auth());
    expect(removed.status).toBe(200);
    expect(removed.body.deleted).toBe(true);
    recipeId = undefined;
  });

  it("stores and returns JSON settings", async () => {
    const saved = await request(app.getHttpServer())
      .put(`/api/settings/${settingKey}`)
      .set(auth())
      .send({ value: { enabled: true, limit: 5 } });
    expect(saved.status).toBe(200);
    expect(saved.body.value).toEqual({ enabled: true, limit: 5 });

    const fetched = await request(app.getHttpServer()).get("/api/settings").query({ key: settingKey }).set(auth());
    expect(fetched.status).toBe(200);
    expect(fetched.body).toEqual({ key: settingKey, value: { enabled: true, limit: 5 } });

    const replaced = await request(app.getHttpServer())
      .put(`/api/settings/${settingKey}`)
      .set(auth())
      .send({ value: "plain-string" });
    expect(replaced.body.value).toBe("plain-string");
  });

  it("upserts the singleton loyalty configuration", async () => {
    const initial = await request(app.getHttpServer()).get("/api/loyalty/config").set(auth());
    expect(initial.status).toBe(200);
    expect(initial.body.restaurantId).toBe("default");

    const updated = await request(app.getHttpServer())
      .put("/api/loyalty/config")
      .set(auth())
      .send({ earnRate: 0.05, redeemRate: 1.5, minRedeemPoints: 50, expiryDays: 180, active: false });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({ earnRate: 0.05, redeemRate: 1.5, minRedeemPoints: 50, expiryDays: 180, active: false });

    const fetched = await request(app.getHttpServer()).get("/api/loyalty/config").set(auth());
    expect(fetched.body.earnRate).toBe(0.05);
  });

  it("records waste, decrements stock and writes batch/ledger entries", async () => {
    wasteIngredientId = `exp-waste-ing-${stamp}`;
    wasteBatchId = `exp-waste-batch-${stamp}`;
    await prisma.ingredient.create({
      data: {
        id: wasteIngredientId,
        name: "Expansion waste ingredient",
        unit: "kg",
        costPerUnit: "50",
        minStock: 0,
        reorderPoint: "999",
        leadTimeDays: 3,
      },
    });
    await prisma.inventory.create({
      data: { branchId, ingredientId: wasteIngredientId, quantity: "10" },
    });
    await prisma.ingredientBatch.create({
      data: {
        id: wasteBatchId,
        batchCode: `EXP-${stamp}`,
        branchId,
        ingredientId: wasteIngredientId,
        quantity: "4",
        expiryDate: new Date(Date.now() + 30 * 86_400_000),
      },
    });

    const created = await request(app.getHttpServer())
      .post("/api/waste")
      .set(auth())
      .send({
        branchId,
        ingredientId: wasteIngredientId,
        batchId: wasteBatchId,
        quantity: "2",
        reason: "spoiled",
      });
    expect(created.status).toBe(201);
    expect(created.body.reason).toBe("spoiled");

    const inventory = await prisma.inventory.findUniqueOrThrow({
      where: { branchId_ingredientId: { branchId, ingredientId: wasteIngredientId } },
    });
    expect(inventory.quantity.toString()).toBe("8");
    const batch = await prisma.ingredientBatch.findUniqueOrThrow({ where: { id: wasteBatchId } });
    expect(batch.quantity.toString()).toBe("2");
    expect(await prisma.batchUsage.count({ where: { batchId: wasteBatchId, usageType: "WASTAGE" } })).toBe(1);
    const adjustment = await prisma.stockAdjustment.findFirstOrThrow({
      where: { ingredientId: wasteIngredientId, type: "WASTAGE" },
    });
    expect(adjustment.quantity.toString()).toBe("-2");

    const listed = await request(app.getHttpServer()).get("/api/waste").query({ branchId }).set(auth());
    expect(listed.status).toBe(200);
    expect(listed.body.some((row: { id: string }) => row.id === created.body.id)).toBe(true);
  });

  it("scopes POS drafts to the current user unless an admin is reading", async () => {
    const saved = await request(app.getHttpServer())
      .put(`/api/pos-drafts/${adminDraftKey}`)
      .set(auth())
      .send({ payload: { cart: [{ id: menuItemId, quantity: 2 }] }, branchId });
    expect(saved.status).toBe(200);
    expect(saved.body.payload).toEqual({ cart: [{ id: menuItemId, quantity: 2 }] });

    const cashier = await prisma.user.findUniqueOrThrow({ where: { email: "cashier@pos.com" } });
    const manager = await prisma.user.findUniqueOrThrow({ where: { email: "manager@pos.com" } });
    await prisma.posDraft.create({
      data: { userId: cashier.id, key: managerDraftKey, payload: '{"cart":[]}', branchId },
    });

    const managerLogin = await request(app.getHttpServer())
      .post("/api/auth/login")
      .send({ email: "manager@pos.com", password: "password123" });
    const managerToken = managerLogin.body.accessToken as string;
    const managerDrafts = await request(app.getHttpServer())
      .get("/api/pos-drafts")
      .set("Authorization", `Bearer ${managerToken}`);
    expect(managerDrafts.status).toBe(200);
    expect(managerDrafts.body.some((row: { key: string }) => row.key === managerDraftKey)).toBe(false);

    const adminDrafts = await request(app.getHttpServer()).get("/api/pos-drafts").set(auth());
    expect(adminDrafts.body.some((row: { key: string }) => row.key === managerDraftKey)).toBe(true);
    expect(manager.id).toBeTruthy();

    const deleted = await request(app.getHttpServer()).delete(`/api/pos-drafts/${adminDraftKey}`).set(auth());
    expect(deleted.body.deleted).toBe(1);
  });

  it("manages kitchen stations", async () => {
    const created = await request(app.getHttpServer())
      .post("/api/kitchen/stations")
      .set(auth())
      .send({ name: "Expansion Grill", code: `EXP-${stamp}`, active: true, sortOrder: 7 });
    expect(created.status).toBe(201);
    stationId = created.body.id as string;

    const listed = await request(app.getHttpServer()).get("/api/kitchen/stations").set(auth());
    expect(listed.status).toBe(200);
    expect(listed.body.some((row: { id: string }) => row.id === stationId)).toBe(true);

    const updated = await request(app.getHttpServer())
      .put(`/api/kitchen/stations/${stationId}`)
      .set(auth())
      .send({ active: false, sortOrder: 9 });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({ active: false, sortOrder: 9 });
  });

  it("reports inventory reorder alerts", async () => {
    const alerts = await request(app.getHttpServer())
      .get("/api/inventory/reorder/alerts")
      .query({ branchId })
      .set(auth());
    expect(alerts.status).toBe(200);
    const alert = alerts.body.find((row: { ingredientId: string }) => row.ingredientId === wasteIngredientId);
    expect(alert).toMatchObject({
      branchId,
      leadTimeDays: 3,
      current: 8,
      reorderPoint: 999,
      suggestedOrderQty: 991,
    });

    const legacyAlias = await request(app.getHttpServer())
      .get("/api/ingredients/reorder/alerts")
      .query({ branchId })
      .set(auth());
    expect(legacyAlias.status).toBe(200);
    expect(legacyAlias.body).toEqual(alerts.body);
  });

  it("returns analytics derived from orders, payments, inventory and waste", async () => {
    customerId = `exp-customer-${stamp}`;
    await prisma.customer.create({
      data: { id: customerId, name: "Expansion Analytics Customer", phone: `EXP${stamp}` },
    });
    for (const index of [1, 2]) {
      const order = await prisma.order.create({
        data: {
          orderNumber: `EXP-ANALYTICS-${stamp}-${index}`,
          branchId,
          customerId,
          status: "COMPLETED",
          total: "100",
          items: {
            create: [{ menuItemId, quantity: 1, unitPrice: "100", total: "100" }],
          },
          payments: { create: [{ method: "CASH", amount: "100", status: "SUCCESS" }] },
        },
      });
      orderIds.push(order.id);
    }

    const response = await request(app.getHttpServer()).get("/api/reports/analytics").set(auth());
    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty("customerLifetimeValue");
    expect(response.body).toHaveProperty("retention");
    expect(response.body).toHaveProperty("reorder");
    expect(response.body).toHaveProperty("wastage");

    const clv = response.body.customerLifetimeValue.find((row: { customerId: string }) => row.customerId === customerId);
    expect(clv).toMatchObject({ name: "Expansion Analytics Customer", orders: 2, spent: 200, repeatRate: 0.5 });
    expect(response.body.reorder.some((row: { ingredientId: string }) => row.ingredientId === wasteIngredientId)).toBe(true);
    const waste = response.body.wastage.find((row: { ingredientId: string }) => row.ingredientId === wasteIngredientId);
    expect(waste).toMatchObject({ quantity: 2, cost: 100, reason: "spoiled" });
  });
});
