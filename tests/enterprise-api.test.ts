import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import { readFileSync } from "node:fs";
import path from "node:path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ENTERPRISE_DESCRIPTORS, ENTERPRISE_REGISTRY_KEYS } from "../src/nest/enterprise/enterprise.registry.js";
import { createNestApp } from "../src/nest/main.js";
import { PrismaService } from "../src/nest/prisma/prisma.service.js";

const suffix = `${Date.now()}-${Math.floor(Math.random() * 100000)}`;
const status = (res: { status: number; body: unknown }) => `status=${res.status} body=${JSON.stringify(res.body)}`;

describe("enterprise coverage API", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let api: ReturnType<typeof request>;
  let adminToken: string;
  let managerToken: string;
  let cashierToken: string;
  let branchAId: string;
  let branchBId: string;
  const recordIds: string[] = [];
  const orderIds: string[] = [];
  const adjustmentIds: string[] = [];
  const createdAt = new Date(Date.now() - 60000);

  beforeAll(async () => {
    app = await createNestApp({ initSocketServer: false });
    await app.init();
    prisma = app.get(PrismaService);
    api = request(app.getHttpServer());

    const login = async (email: string) => {
      const res = await api.post("/api/auth/login").send({ email, password: "password123" });
      expect(status(res)).toMatch(/status=200/);
      return res.body.accessToken as string;
    };
    [adminToken, managerToken, cashierToken] = await Promise.all([
      login("admin@pos.com"),
      login("manager@pos.com"),
      login("cashier@pos.com"),
    ]);

    const manager = await prisma.user.findUniqueOrThrow({ where: { email: "manager@pos.com" } });
    if (!manager.branchId) throw new Error("Seed manager must have a branch");
    branchAId = manager.branchId;
    const branchA = await prisma.branch.findUniqueOrThrow({ where: { id: branchAId } });
    const branchB = await prisma.branch.create({
      data: { restaurantId: branchA.restaurantId, name: `Enterprise B ${suffix}`, code: `ENTB-${suffix}` },
    });
    branchBId = branchB.id;
    await prisma.inventory.upsert({
      where: { branchId_ingredientId: { branchId: branchBId, ingredientId: "ing-0" } },
      update: { quantity: 0 },
      create: { branchId: branchBId, ingredientId: "ing-0", quantity: 0 },
    });
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.enterpriseRecord.deleteMany({ where: { id: { in: recordIds } } });
      if (adjustmentIds.length) await prisma.stockAdjustment.deleteMany({ where: { id: { in: adjustmentIds } } });
      if (orderIds.length) {
        await prisma.payment.deleteMany({ where: { orderId: { in: orderIds } } });
        await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
      }
      if (branchBId) {
        await prisma.inventory.deleteMany({ where: { branchId: branchBId } });
        await prisma.branch.deleteMany({ where: { id: branchBId } });
      }
    }
    if (app) await app.close();
  });

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  it("keeps the backend registry in exact parity with the frozen shared catalog", () => {
    const catalogPath = path.resolve(__dirname, "../../restaurant-pos/packages/shared/src/enterpriseCatalog.ts");
    const text = readFileSync(catalogPath, "utf8");
    const catalogKeys = [...text.matchAll(/\bdefine\(\s*["']([^"']+)["']/g)].map((match) => match[1]);
    expect(catalogKeys).toHaveLength(166);
    expect(new Set(ENTERPRISE_REGISTRY_KEYS)).toEqual(new Set(catalogKeys));
    expect(ENTERPRISE_REGISTRY_KEYS).toHaveLength(catalogKeys.length);
    expect(new Set(ENTERPRISE_REGISTRY_KEYS).size).toBe(ENTERPRISE_REGISTRY_KEYS.length);
  });

  it("serves every allowlisted resource, report and system descriptor without a 500", async () => {
    const resources = ENTERPRISE_DESCRIPTORS.filter((descriptor) => descriptor.surface === "resource");
    const reports = ENTERPRISE_DESCRIPTORS.filter((descriptor) => descriptor.surface === "report");
    const systems = ENTERPRISE_DESCRIPTORS.filter((descriptor) => descriptor.surface === "system");
    expect(resources.length).toBeGreaterThan(0);
    expect(reports.length).toBeGreaterThan(0);
    expect(systems.length).toBeGreaterThan(0);

    for (const descriptor of resources) {
      const res = await api.get(`/api/enterprise/resources/${descriptor.key}`).set(auth(adminToken));
      expect(res.status, `resource ${descriptor.key}: ${status(res)}`).toBe(200);
      expect(res.body.descriptor.key).toBe(descriptor.key);
      expect(Array.isArray(res.body.items)).toBe(true);
    }
    for (const descriptor of reports) {
      const res = await api.get(`/api/enterprise/reports/${descriptor.key}`).set(auth(adminToken));
      expect(res.status, `report ${descriptor.key}: ${status(res)}`).toBe(200);
      expect(res.body.reportKey).toBe(descriptor.key);
      expect(Array.isArray(res.body.rows)).toBe(true);
      expect(typeof res.body.summary).toBe("object");
    }
    for (const descriptor of systems) {
      const res = await api.get(`/api/enterprise/system/${descriptor.key}`).set(auth(adminToken));
      expect(res.status, `system ${descriptor.key}: ${status(res)}`).toBe(200);
      expect(res.body.key).toBe(descriptor.key);
      expect(Array.isArray(res.body.sections)).toBe(true);
      expect(JSON.stringify(res.body)).not.toContain("DATABASE_URL");
    }
  });

  it("creates, lists, updates, archives, restores and audits a resource record", async () => {
    const createRes = await api
      .post("/api/enterprise/resources/waitlistManagement")
      .set(auth(managerToken))
      .send({
        name: `Party ${suffix}`,
        branchId: branchAId,
        status: "PENDING",
        notes: "Initial note",
        reason: "created by enterprise test",
        unknownField: "must be stripped",
      });
    expect(status(createRes)).toMatch(/status=201/);
    expect(createRes.body.branchId).toBe(branchAId);
    expect(createRes.body.id).toBeTruthy();
    expect(createRes.body.unknownField).toBeUndefined();
    const id = createRes.body.id as string;
    recordIds.push(id);

    const listRes = await api
      .get("/api/enterprise/resources/waitlistManagement")
      .query({ search: suffix, branchId: branchBId })
      .set(auth(managerToken));
    expect(status(listRes)).toMatch(/status=200/);
    expect(listRes.body.items.some((item: { id: string }) => item.id === id)).toBe(true);
    expect(listRes.body.descriptor.key).toBe("waitlistManagement");
    expect(listRes.body.total).toBeGreaterThan(0);

    const updateRes = await api
      .patch(`/api/enterprise/resources/waitlistManagement/${id}`)
      .set({ ...auth(managerToken), "x-request-id": `ent-test-${suffix}`, "user-agent": "enterprise-api-test" })
      .send({ name: `Party updated ${suffix}`, status: "COMPLETED", reason: "seat assigned" });
    expect(status(updateRes)).toMatch(/status=200/);
    expect(updateRes.body.name).toBe(`Party updated ${suffix}`);

    const audit = await prisma.auditLog.findFirst({
      where: { action: "enterprise.waitlistManagement.update", entityId: id },
      orderBy: { createdAt: "desc" },
    });
    expect(audit).toBeTruthy();
    const details = JSON.parse(audit!.details ?? "{}") as Record<string, unknown>;
    const before = JSON.parse(audit!.before ?? "{}") as Record<string, unknown>;
    const after = JSON.parse(audit!.after ?? "{}") as Record<string, unknown>;
    expect(details).toMatchObject({
      module: "enterprise",
      entity: "waitlistManagement",
      entityId: id,
      action: "enterprise.waitlistManagement.update",
      branchId: branchAId,
      requestId: `ent-test-${suffix}`,
      reason: "seat assigned",
    });
    expect(details.timestamp).toBeTruthy();
    expect(details.device).toBe("enterprise-api-test");
    expect(before.name).toBe(`Party ${suffix}`);
    expect(after.name).toBe(`Party updated ${suffix}`);
    expect(audit!.userId).toBeTruthy();

    const deleteRes = await api
      .delete(`/api/enterprise/resources/waitlistManagement/${id}`)
      .set(auth(managerToken));
    expect(status(deleteRes)).toMatch(/status=200/);
    const afterDelete = await api
      .get(`/api/enterprise/resources/waitlistManagement/${id}`)
      .set(auth(managerToken));
    expect(afterDelete.status).toBe(404);
    const recycle = await api.get("/api/enterprise/resources/recycleBin").set(auth(adminToken));
    expect(status(recycle)).toMatch(/status=200/);
    expect(recycle.body.items.some((item: { id: string }) => item.id === id)).toBe(true);

    const restoreRes = await api
      .post(`/api/enterprise/resources/waitlistManagement/${id}/restore`)
      .set(auth(managerToken))
      .send({ reason: "restored by enterprise test" });
    expect(status(restoreRes)).toMatch(/status=200/);
    expect(restoreRes.body.deletedAt).toBeNull();
    const restoreAudit = await prisma.auditLog.findFirst({
      where: { action: "enterprise.waitlistManagement.restore", entityId: id },
      orderBy: { createdAt: "desc" },
    });
    expect(restoreAudit).toBeTruthy();
    expect(JSON.parse(restoreAudit!.before ?? "{}")).toMatchObject({ id });
    expect(JSON.parse(restoreAudit!.after ?? "{}")).toMatchObject({ id, deletedAt: null });
  });

  it("pins branch-bound users to their JWT branch", async () => {
    const crossBranchCreate = await api
      .post("/api/enterprise/resources/waitlistManagement")
      .set(auth(managerToken))
      .send({ name: `Cross branch ${suffix}`, branchId: branchBId, status: "PENDING" });
    expect(crossBranchCreate.status).toBe(403);

    const ownCreate = await api
      .post("/api/enterprise/resources/waitlistManagement")
      .set(auth(managerToken))
      .send({ name: `Own branch ${suffix}`, status: "PENDING" });
    expect(status(ownCreate)).toMatch(/status=201/);
    expect(ownCreate.body.branchId).toBe(branchAId);
    recordIds.push(ownCreate.body.id);

    const listed = await api
      .get("/api/enterprise/resources/waitlistManagement")
      .query({ branchId: branchBId, pageSize: 100 })
      .set(auth(managerToken));
    expect(status(listed)).toMatch(/status=200/);
    expect(listed.body.items.length).toBeGreaterThan(0);
    expect(listed.body.items.every((item: { branchId: string }) => item.branchId === branchAId)).toBe(true);

    const adminCreate = await api
      .post("/api/enterprise/resources/waitlistManagement")
      .set(auth(adminToken))
      .send({ name: `Admin branch B ${suffix}`, branchId: branchBId, status: "PENDING" });
    expect(status(adminCreate)).toMatch(/status=201/);
    recordIds.push(adminCreate.body.id);
    const forbidden = await api
      .get(`/api/enterprise/resources/waitlistManagement/${adminCreate.body.id}`)
      .set(auth(managerToken));
    expect(forbidden.status).toBe(403);
  });

  it("denies cashier access to enterprise resources, audit reports and system state", async () => {
    const create = await api
      .post("/api/enterprise/resources/localization")
      .set(auth(cashierToken))
      .send({ name: `Denied ${suffix}`, status: "PENDING" });
    expect(create.status).toBe(403);
    const auditReport = await api.get("/api/enterprise/reports/createHistory").set(auth(cashierToken));
    expect(auditReport.status).toBe(403);
    const system = await api.get("/api/enterprise/system/systemHealth").set(auth(cashierToken));
    expect(system.status).toBe(403);
  });

  it("returns 404 for unknown keys and never accepts arbitrary table names", async () => {
    for (const route of [
      "/api/enterprise/resources/notAKey",
      "/api/enterprise/reports/notAKey",
      "/api/enterprise/system/notAKey",
      "/api/enterprise/resources/User",
    ]) {
      const res = await api.get(route).set(auth(adminToken));
      expect(res.status, `${route}: ${status(res)}`).toBe(404);
    }
    const post = await api
      .post("/api/enterprise/resources/AuditLog")
      .set(auth(adminToken))
      .send({ name: "nope" });
    expect(post.status).toBe(404);
  });

  it("computes reports from real persisted orders and payments", async () => {
    const order = await prisma.order.create({
      data: {
        orderNumber: `ENT-${suffix}`,
        branchId: branchAId,
        type: "DINE_IN",
        status: "COMPLETED",
        subtotal: 75,
        total: 75,
        items: {
          create: [{ menuItemId: "item-0", quantity: 1, unitPrice: 75, total: 75 }],
        },
        payments: { create: [{ method: "CASH", amount: 75, status: "SUCCESS" }] },
      },
    });
    orderIds.push(order.id);

    const report = await api
      .get("/api/enterprise/reports/branchPerformance")
      .query({ branchId: branchAId })
      .set(auth(adminToken));
    expect(status(report)).toMatch(/status=200/);
    expect(report.body.reportKey).toBe("branchPerformance");
    expect(report.body.branchId).toBe(branchAId);
    expect(report.body.summary.orders).toBeGreaterThanOrEqual(1);
    expect(report.body.summary.revenue).toBeGreaterThanOrEqual(75);
    expect(report.body.rows.some((row: { branchId: string }) => row.branchId === branchAId)).toBe(true);

    const audit = await prisma.auditLog.findFirst({
      where: { action: "enterprise.branchPerformance.report.export" },
      orderBy: { createdAt: "desc" },
    });
    expect(audit).toBeTruthy();
  });

  it("exposes real system state without connection strings or secrets", async () => {
    const health = await api.get("/api/enterprise/system/systemHealth").set(auth(adminToken));
    expect(status(health)).toMatch(/status=200/);
    expect(health.body.key).toBe("systemHealth");
    expect(["ok", "degraded"]).toContain(health.body.status);
    expect(health.body.generatedAt).toBeTruthy();
    expect(health.body.sections.length).toBeGreaterThan(0);
    const serialized = JSON.stringify(health.body);
    for (const forbidden of ["DATABASE_URL", "POSTGRES_URL", "file:", "postgres://", "dev-secret"]) {
      expect(serialized).not.toContain(forbidden);
    }

    const database = await api.get("/api/enterprise/system/databaseManagement").set(auth(adminToken));
    expect(status(database)).toMatch(/status=200/);
    const serializedDatabase = JSON.stringify(database.body);
    expect(serializedDatabase).toContain("enterprise_coverage");
    expect(serializedDatabase).toContain("EnterpriseRecord");
    expect(serializedDatabase).not.toContain("DATABASE_URL");
    expect(serializedDatabase).not.toContain("file:");

    const backup = await api.get("/api/enterprise/system/backupRecovery").set(auth(adminToken));
    expect(status(backup)).toMatch(/status=200/);
    expect(Array.isArray(backup.body.sections[0].rows)).toBe(true);
  });

  it("posts a stock transfer as one transaction that moves both branch inventories", async () => {
    const locationA = { branchId_ingredientId: { branchId: branchAId, ingredientId: "ing-0" } };
    const beforeA = await prisma.inventory.findUniqueOrThrow({ where: locationA });
    const beforeB = await prisma.inventory.findUniqueOrThrow({
      where: { branchId_ingredientId: { branchId: branchBId, ingredientId: "ing-0" } },
    });
    const quantity = 2;
    const adjustmentCountBefore = await prisma.stockAdjustment.count();

    const res = await api
      .post("/api/enterprise/resources/stockTransfers")
      .set(auth(adminToken))
      .send({
        name: `Transfer ${suffix}`,
        fromBranchId: branchAId,
        toBranchId: branchBId,
        ingredientId: "ing-0",
        quantity,
        unit: "kg",
        date: new Date().toISOString(),
        status: "COMPLETED",
        reason: `Enterprise transfer test ${suffix}`,
      });
    expect(status(res)).toMatch(/status=201/);
    expect(res.body.sideEffects).toContain("SOURCE_DECREMENTED");
    expect(res.body.sideEffects).toContain("DESTINATION_INCREMENTED");
    recordIds.push(res.body.id);

    const afterA = await prisma.inventory.findUniqueOrThrow({ where: locationA });
    const afterB = await prisma.inventory.findUniqueOrThrow({
      where: { branchId_ingredientId: { branchId: branchBId, ingredientId: "ing-0" } },
    });
    expect(Number(afterA.quantity)).toBe(Number(beforeA.quantity) - quantity);
    expect(Number(afterB.quantity)).toBe(Number(beforeB.quantity) + quantity);
    const adjustments = await prisma.stockAdjustment.findMany({
      where: { reason: `Enterprise transfer test ${suffix}` },
    });
    expect(adjustments).toHaveLength(2);
    expect(adjustments.reduce((sum, row) => sum + Number(row.quantity), 0)).toBe(0);
    adjustmentIds.push(...adjustments.map((row) => row.id));
    expect(await prisma.stockAdjustment.count()).toBe(adjustmentCountBefore + 2);

    await prisma.inventory.update({ where: locationA, data: { quantity: beforeA.quantity.toString() } });
    await prisma.inventory.update({
      where: { branchId_ingredientId: { branchId: branchBId, ingredientId: "ing-0" } },
      data: { quantity: beforeB.quantity.toString() },
    });
  });

  it("persists finance workflows and includes them in the accounts-payable report", async () => {
    const res = await api
      .post("/api/enterprise/resources/expenseManagement")
      .set(auth(adminToken))
      .send({
        name: `Expense ${suffix}`,
        branchId: branchAId,
        amount: 42.5,
        method: "CASH",
        date: new Date().toISOString(),
        status: "COMPLETED",
        reference: `REF-${suffix}`,
      });
    expect(status(res)).toMatch(/status=201/);
    expect(res.body.sideEffects).toBe("FINANCE_RECORD_PERSISTED");
    recordIds.push(res.body.id);

    const report = await api
      .get("/api/enterprise/reports/accountsPayable")
      .query({ branchId: branchAId, from: createdAt.toISOString() })
      .set(auth(adminToken));
    expect(status(report)).toMatch(/status=200/);
    expect(report.body.rows.some((row: { id: string }) => row.id === res.body.id)).toBe(true);
    expect(report.body.summary.total).toBeGreaterThanOrEqual(42.5);
  });

  it("reports NONE for workflows without a real integration", async () => {
    const res = await api
      .post("/api/enterprise/resources/waitlistManagement")
      .set(auth(managerToken))
      .send({ name: `No side effects ${suffix}`, status: "PENDING" });
    expect(status(res)).toMatch(/status=201/);
    expect(res.body.sideEffects).toBe("NONE");
    recordIds.push(res.body.id);
  });
});
