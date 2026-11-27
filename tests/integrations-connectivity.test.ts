import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createNestApp } from "../src/nest/main.js";
import { PrismaService } from "../src/nest/prisma/prisma.service.js";

const suffix = `${Date.now()}-${Math.floor(Math.random() * 100000)}`;

describe("integration connectivity API", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let api: ReturnType<typeof request>;
  let adminToken: string;
  let managerToken: string;
  let cashierToken: string;
  let branchAId: string;
  let branchBId: string;
  const connectionIds: string[] = [];

  beforeAll(async () => {
    app = await createNestApp({ initSocketServer: false });
    await app.init();
    prisma = app.get(PrismaService);
    api = request(app.getHttpServer());

    const login = async (email: string) => {
      const res = await api.post("/api/auth/login").send({ email, password: "password123" });
      expect(res.status).toBe(200);
      return res.body.accessToken as string;
    };
    [adminToken, managerToken, cashierToken] = await Promise.all([
      login("admin@pos.com"),
      login("manager@pos.com"),
      login("cashier@pos.com"),
    ]);
    const branchA = await prisma.branch.findFirstOrThrow();
    branchAId = branchA.id;
    const branchB = await prisma.branch.upsert({
      where: { code: `INT-B-${suffix}` },
      update: {},
      create: { restaurantId: branchA.restaurantId, name: "Integration Branch B", code: `INT-B-${suffix}` },
    });
    branchBId = branchB.id;
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.integrationLog.deleteMany({ where: { connectionId: { in: connectionIds } } });
      await prisma.integrationConnection.deleteMany({ where: { id: { in: connectionIds } } });
      if (branchBId) await prisma.branch.deleteMany({ where: { id: branchBId } });
    }
    if (app) await app.close();
  });

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function createConnection(token: string, payload: Record<string, unknown>): Promise<any> {
    const res = await api.post("/api/integrations/connections").set(auth(token)).send(payload);
    expect(res.status).toBe(201);
    connectionIds.push(res.body.id);
    return res.body;
  }

  it("guards connections with RBAC and strips/rejects credential material", async () => {
    const denied = await api
      .post("/api/integrations/connections")
      .set(auth(cashierToken))
      .send({ provider: "WHATSAPP", displayName: "Denied" });
    expect(denied.status).toBe(403);
    expect((await api.get("/api/integrations/connections").set(auth(cashierToken))).status).toBe(403);

    const rejected = await api
      .post("/api/integrations/connections")
      .set(auth(managerToken))
      .send({
        provider: "WHATSAPP",
        displayName: "Secret carrier",
        secret: "super-secret-value",
        apiKey: "key-should-never-be-stored",
      });
    expect(rejected.status).toBe(400);
    expect(JSON.stringify(rejected.body)).not.toContain("super-secret-value");
    expect(await prisma.integrationConnection.count({ where: { displayName: "Secret carrier" } })).toBe(0);

    const badProvider = await api
      .post("/api/integrations/connections")
      .set(auth(managerToken))
      .send({ provider: "UNKNOWN_PROVIDER", displayName: "Bad provider" });
    expect(badProvider.status).toBe(400);
    const badRef = await api
      .post("/api/integrations/connections")
      .set(auth(managerToken))
      .send({ provider: "WHATSAPP", displayName: "Bad ref", secretRef: "sk-live-secret-value" });
    expect(badRef.status).toBe(400);
    const badEndpoint = await api
      .post("/api/integrations/connections")
      .set(auth(managerToken))
      .send({ provider: "WHATSAPP", displayName: "Bad endpoint", endpoint: "not-a-url" });
    expect(badEndpoint.status).toBe(400);

    const created = await createConnection(managerToken, {
      provider: "WHATSAPP",
      displayName: `WhatsApp ${suffix}`,
      endpoint: "https://example.com/webhook",
      secretRef: "WHATSAPP_ACCESS_TOKEN",
      branchId: branchBId,
      createdById: "client-actor",
    });
    expect(created.branchId).toBe(branchAId);
    expect(Object.keys(created).sort()).toEqual(
      [
        "id",
        "provider",
        "displayName",
        "enabled",
        "status",
        "endpoint",
        "secretRef",
        "lastSyncAt",
        "lastError",
        "branchId",
        "createdAt",
        "updatedAt",
      ].sort()
    );
    expect(created.secretRef).toBe("WHATSAPP_ACCESS_TOKEN");
    const serialized = JSON.stringify(created);
    expect(serialized).not.toContain("super-secret-value");
    expect(serialized).not.toContain("key-should-never-be-stored");
    const row = await prisma.integrationConnection.findUniqueOrThrow({ where: { id: created.id } });
    expect(row.secretRef).toBe("WHATSAPP_ACCESS_TOKEN");
    expect(row.createdById).toBeTruthy();
  });

  it("scopes connection metadata and blocks cross-branch mutation", async () => {
    const own = await createConnection(managerToken, {
      provider: "ONLINE_ORDERING",
      displayName: `Own connection ${suffix}`,
    });
    const other = await createConnection(adminToken, {
      provider: "TAX",
      displayName: `Other branch connection ${suffix}`,
      branchId: branchBId,
    });

    const listed = await api.get("/api/integrations/connections").set(auth(managerToken));
    expect(listed.status).toBe(200);
    expect(listed.body.some((item: { id: string }) => item.id === own.id)).toBe(true);
    expect(listed.body.some((item: { id: string }) => item.id === other.id)).toBe(false);

    const adminList = await api
      .get("/api/integrations/connections")
      .query({ branchId: branchBId })
      .set(auth(adminToken));
    expect(adminList.status).toBe(200);
    expect(adminList.body.some((item: { id: string }) => item.id === other.id)).toBe(true);

    const update = await api
      .put(`/api/integrations/connections/${other.id}`)
      .set(auth(managerToken))
      .send({ displayName: "Hijacked" });
    expect(update.status).toBe(403);
    const sync = await api.post(`/api/integrations/connections/${other.id}/sync`).set(auth(managerToken));
    expect(sync.status).toBe(403);
    const remove = await api.delete(`/api/integrations/connections/${other.id}`).set(auth(managerToken));
    expect(remove.status).toBe(403);
  });

  it("records honest sync attempts, audit rows and queryable real logs", async () => {
    const missingRef = `UNSET_INTEGRATION_SECRET_${suffix.replace(/[^A-Za-z0-9]/g, "_").toUpperCase()}`;
    delete process.env[missingRef];
    const failed = await createConnection(managerToken, {
      provider: "ACCOUNTING",
      displayName: `Accounting ${suffix}`,
      secretRef: missingRef,
    });

    const failedSync = await api.post(`/api/integrations/connections/${failed.id}/sync`).set(auth(managerToken));
    expect(failedSync.status).toBe(201);
    expect(failedSync.body.status).toBe("FAILED");
    expect(failedSync.body.lastSyncAt).toBeTruthy();
    expect(failedSync.body.lastError).toContain(missingRef);
    expect(failedSync.body.secretRef).toBe(missingRef);

    const attempted = await createConnection(managerToken, {
      provider: "WEBHOOK",
      displayName: `Webhook ${suffix}`,
    });
    const attemptedSync = await api.post(`/api/integrations/connections/${attempted.id}/sync`).set(auth(managerToken));
    expect(attemptedSync.status).toBe(201);
    expect(attemptedSync.body.status).toBe("ATTEMPTED");
    expect(attemptedSync.body.lastSyncAt).toBeTruthy();
    expect(attemptedSync.body.lastError).toBeNull();

    const logs = await api
      .get("/api/integrations/logs")
      .query({ provider: "ACCOUNTING" })
      .set(auth(managerToken));
    expect(logs.status).toBe(200);
    expect(logs.body.length).toBeGreaterThan(0);
    expect(Object.keys(logs.body[0]).sort()).toEqual(
      ["id", "provider", "event", "status", "message", "actorId", "createdAt"].sort()
    );
    expect(logs.body.some((log: { status: string }) => log.status === "FAILED")).toBe(true);
    expect(JSON.stringify(logs.body)).not.toContain(missingRef + "=value");

    const storedLogs = await prisma.integrationLog.findMany({
      where: { connectionId: { in: [failed.id, attempted.id] } },
    });
    expect(storedLogs.some((log) => log.event === "connection.sync" && log.status === "FAILED")).toBe(true);
    expect(storedLogs.some((log) => log.event === "connection.sync" && log.status === "ATTEMPTED")).toBe(true);

    const audit = await prisma.auditLog.findFirst({
      where: { action: "integration.sync", entityId: failed.id },
    });
    expect(audit).not.toBeNull();

    const deleted = await api.delete(`/api/integrations/connections/${attempted.id}`).set(auth(managerToken));
    expect(deleted.status).toBe(200);
    expect(deleted.body).toEqual({ deleted: true });
    const deleteAudit = await prisma.auditLog.findFirst({
      where: { action: "integration.connection.delete", entityId: attempted.id },
    });
    expect(deleteAudit).not.toBeNull();
  });

  it("keeps the environment status endpoint secret-free", async () => {
    const res = await api.get("/api/integrations/status").set(auth(adminToken));
    expect(res.status).toBe(200);
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toMatch(/secret-1|long-lived-token|webhook-secret/i);
  });
});
