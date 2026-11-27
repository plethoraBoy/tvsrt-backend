import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { APPROVAL_DECIDE_PERMISSION } from "../src/nest/automation/automation.schemas.js";
import { advanceNextRun, AutomationSchedulerService } from "../src/nest/automation/automation-scheduler.service.js";
import { AutomationController } from "../src/nest/automation/automation.controller.js";
import { PERMISSIONS_KEY } from "../src/nest/common/decorators/permissions.decorator.js";
import { createNestApp } from "../src/nest/main.js";
import { PrismaService } from "../src/nest/prisma/prisma.service.js";

const suffix = `${Date.now()}-${Math.floor(Math.random() * 100000)}`;

describe("automation and workflows API", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let api: ReturnType<typeof request>;
  let adminToken: string;
  let managerToken: string;
  let approverToken: string;
  let cashierToken: string;
  let branchAId: string;
  let branchBId: string;
  let managerId: string;
  let approverId: string;
  const ruleIds: string[] = [];
  const taskIds: string[] = [];
  const approvalIds: string[] = [];
  const createdBatchIds: string[] = [];
  const createdTicketIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdDraftIds: string[] = [];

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

    // Scope every fixture to the manager's real branch; branch.findFirst() can
    // return a branch created by an earlier test in the shared seeded DB.
    const manager = await prisma.user.findUniqueOrThrow({ where: { email: "manager@pos.com" } });
    managerId = manager.id;
    if (!manager.branchId) throw new Error("Seed manager must have a branch");
    branchAId = manager.branchId;
    const branchA = await prisma.branch.findUniqueOrThrow({ where: { id: branchAId } });
    const branchB = await prisma.branch.upsert({
      where: { code: `AUTO-B-${suffix}` },
      update: {},
      create: { restaurantId: branchA.restaurantId, name: "Automation Branch B", code: `AUTO-B-${suffix}` },
    });
    branchBId = branchB.id;
    const approver = await prisma.user.upsert({
      where: { email: `approver-${suffix}@pos.test` },
      update: { roleId: manager.roleId, branchId: branchAId, active: true },
      create: {
        email: `approver-${suffix}@pos.test`,
        username: `approver-${suffix}`,
        name: "Automation Approver",
        passwordHash: manager.passwordHash,
        roleId: manager.roleId,
        branchId: branchAId,
      },
    });
    approverId = approver.id;
    approverToken = await login(approver.email);
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.approvalRequest.deleteMany({ where: { id: { in: approvalIds } } });
      await prisma.scheduledTask.deleteMany({ where: { id: { in: taskIds } } });
      await prisma.workflowRule.deleteMany({ where: { id: { in: ruleIds } } });
      await prisma.kitchenTicket.deleteMany({ where: { id: { in: createdTicketIds } } });
      await prisma.order.deleteMany({ where: { id: { in: createdOrderIds } } });
      await prisma.ingredientBatch.deleteMany({ where: { id: { in: createdBatchIds } } });
      await prisma.posDraft.deleteMany({ where: { id: { in: createdDraftIds } } });
      // Shared test DB: remove the temporary approver (otherwise report tests
      // see an extra active user) and the temporary branch created above.
      if (approverId) {
        await prisma.user.deleteMany({ where: { id: approverId } });
      }
      if (branchBId) {
        await prisma.branch.deleteMany({ where: { id: branchBId } });
      }
    }
    if (app) await app.close();
  });

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function createRule(token: string, payload: Record<string, unknown>): Promise<any> {
    const res = await api.post("/api/automation/rules").set(auth(token)).send(payload);
    expect(res.status).toBe(201);
    ruleIds.push(res.body.id);
    return res.body;
  }

  it("enforces RBAC, Zod allowlists and server-side branch scope", async () => {
    const denied = await api
      .post("/api/automation/rules")
      .set(auth(cashierToken))
      .send({ name: "Denied", trigger: "LOW_STOCK", actions: ["AUDIT_EVENT"] });
    expect(denied.status).toBe(403);

    const created = await createRule(managerToken, {
      name: `Low stock ${suffix}`,
      trigger: "LOW_STOCK",
      conditions: { ingredientId: "ing-0" },
      actions: ["AUDIT_EVENT"],
      branchId: branchBId,
      id: "client-supplied-id",
      createdById: "client-supplied-actor",
    });
    expect(created.branchId).toBe(branchAId);
    expect(created.createdById).toBe(managerId);
    expect(created.id).not.toBe("client-supplied-id");
    expect(created.conditions).toEqual({ ingredientId: "ing-0" });
    expect(created.actions).toEqual(["AUDIT_EVENT"]);

    const listed = await api
      .get("/api/automation/rules")
      .query({ branchId: branchBId })
      .set(auth(managerToken));
    expect(listed.status).toBe(200);
    expect(listed.body.length).toBeGreaterThan(0);
    expect(listed.body.every((rule: { branchId: string }) => rule.branchId === branchAId)).toBe(true);

    const crossBranch = await createRule(adminToken, {
      name: `Other branch ${suffix}`,
      trigger: "EXPIRY_SOON",
      actions: ["AUDIT_EVENT"],
      branchId: branchBId,
    });
    expect(crossBranch.branchId).toBe(branchBId);
    const forbidden = await api.get(`/api/automation/rules/${crossBranch.id}`).set(auth(managerToken));
    expect(forbidden.status).toBe(403);

    const badTrigger = await api
      .post("/api/automation/rules")
      .set(auth(managerToken))
      .send({ name: "Bad", trigger: "DELETE_EVERYTHING", actions: ["AUDIT_EVENT"] });
    expect(badTrigger.status).toBe(400);
    const badAction = await api
      .post("/api/automation/rules")
      .set(auth(managerToken))
      .send({ name: "Bad", trigger: "LOW_STOCK", actions: ["DROP_TABLE"] });
    expect(badAction.status).toBe(400);
  });

  it("runs a rule against persisted low-stock rows and audits the run", async () => {
    const location = { branchId_ingredientId: { branchId: branchAId, ingredientId: "ing-0" } };
    const original = await prisma.inventory.findUniqueOrThrow({ where: location });
    const rule = await createRule(managerToken, {
      name: `Low stock run ${suffix}`,
      trigger: "LOW_STOCK",
      conditions: { ingredientId: "ing-0", threshold: 1 },
      actions: ["AUDIT_EVENT"],
    });
    try {
      await prisma.inventory.update({ where: location, data: { quantity: 1 } });
      // No request body: the URL/JWT carry everything this action needs.
      const runRes = await api.post(`/api/automation/rules/${rule.id}/run`).set(auth(managerToken));
      expect(runRes.status).toBe(201);
      expect(Object.keys(runRes.body).sort()).toEqual(
        ["id", "ruleId", "status", "matched", "details", "error", "actorId", "createdAt", "finishedAt"].sort()
      );
      expect(runRes.body.status).toBe("SUCCESS");
      expect(runRes.body.matched).toBe(1);
      expect(runRes.body.details[0]).toMatchObject({
        type: "LOW_STOCK",
        inventoryId: original.id,
        ingredientId: "ing-0",
      });
      expect(runRes.body.actorId).toBe(managerId);
      expect(runRes.body.finishedAt).toBeTruthy();

      const persisted = await prisma.workflowRun.findUniqueOrThrow({ where: { id: runRes.body.id } });
      expect(persisted.status).toBe("SUCCESS");
      expect(persisted.matched).toBe(1);
      const audit = await prisma.auditLog.findFirst({
        where: { action: "workflow.run", entityId: rule.id },
        orderBy: { createdAt: "desc" },
      });
      expect(audit?.userId).toBe(managerId);
    } finally {
      await prisma.inventory.update({ where: location, data: { quantity: original.quantity.toString() } });
    }
  });

  it("evaluates expiry, kitchen delay and draft sync against real operational tables", async () => {
    const now = new Date();
    const batch = await prisma.ingredientBatch.create({
      data: {
        batchCode: `AUTO-BATCH-${suffix}`,
        branchId: branchAId,
        ingredientId: "ing-1",
        quantity: 2,
        expiryDate: new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000),
      },
    });
    createdBatchIds.push(batch.id);

    // More than 24h old so the DRAFT_SYNC condition matches as well.
    const old = new Date(now.getTime() - 48 * 60 * 60 * 1000);
    const order = await prisma.order.create({
      data: {
        orderNumber: `AUTO-DELAY-${suffix}`,
        branchId: branchAId,
        status: "PREPARING",
        createdAt: old,
      },
    });
    createdOrderIds.push(order.id);
    const ticket = await prisma.kitchenTicket.create({
      data: { orderId: order.id, station: "MAIN", status: "PREPARING", createdAt: old },
    });
    createdTicketIds.push(ticket.id);

    const draft = await prisma.posDraft.create({
      data: {
        userId: managerId,
        key: `auto-draft-${suffix}`,
        payload: "{}",
        branchId: branchAId,
        updatedAt: old,
      },
    });
    createdDraftIds.push(draft.id);

    const cases = [
      {
        trigger: "EXPIRY_SOON",
        conditions: { days: 7 },
        expectedId: batch.id,
        detailKey: "batchId",
      },
      {
        trigger: "KITCHEN_DELAY",
        conditions: { minutes: 30 },
        expectedId: ticket.id,
        detailKey: "ticketId",
      },
      {
        trigger: "DRAFT_SYNC",
        conditions: { hours: 24 },
        expectedId: draft.id,
        detailKey: "draftId",
      },
    ] as const;

    for (const testCase of cases) {
      const rule = await createRule(managerToken, {
        name: `${testCase.trigger} ${suffix}`,
        trigger: testCase.trigger,
        conditions: testCase.conditions,
        actions: ["AUDIT_EVENT"],
      });
      const res = await api.post(`/api/automation/rules/${rule.id}/run`).set(auth(managerToken));
      expect(res.status, `${testCase.trigger} run`).toBe(201);
      expect(res.body.status).toBe("SUCCESS");
      expect(res.body.matched).toBeGreaterThan(0);
      expect(res.body.details).toEqual(
        expect.arrayContaining([expect.objectContaining({ [testCase.detailKey]: testCase.expectedId })])
      );
    }
  });

  it("restricts approval decisions to approvers and enforces state and self-approval", async () => {
    const permissions = new Reflector().get<string[]>(
      PERMISSIONS_KEY,
      AutomationController.prototype.decideApproval
    );
    expect(permissions).toContain(APPROVAL_DECIDE_PERMISSION);

    const created = await api
      .post("/api/automation/approvals")
      .set(auth(managerToken))
      .send({ subject: `Approve ${suffix}`, approverId: approverId });
    expect(created.status).toBe(201);
    approvalIds.push(created.body.id);

    const cashier = await api
      .post(`/api/automation/approvals/${created.body.id}/decide`)
      .set(auth(cashierToken))
      .send({ decision: "APPROVE" });
    expect(cashier.status).toBe(403);

    const requester = await api
      .post(`/api/automation/approvals/${created.body.id}/decide`)
      .set(auth(managerToken))
      .send({ decision: "APPROVE" });
    expect(requester.status).toBe(403);

    const decided = await api
      .post(`/api/automation/approvals/${created.body.id}/decide`)
      .set(auth(approverToken))
      .send({ decision: "APPROVE", comment: "Verified" });
    expect(decided.status).toBe(201);
    expect(decided.body).toMatchObject({ status: "APPROVED", decision: "APPROVE", comment: "Verified" });
    expect(decided.body.decidedAt).toBeTruthy();

    const again = await api
      .post(`/api/automation/approvals/${created.body.id}/decide`)
      .set(auth(approverToken))
      .send({ decision: "REJECT" });
    expect(again.status).toBe(409);

    const selfCreated = await api
      .post("/api/automation/approvals")
      .set(auth(approverToken))
      .send({ subject: `Self ${suffix}` });
    expect(selfCreated.status).toBe(201);
    approvalIds.push(selfCreated.body.id);
    const selfApprove = await api
      .post(`/api/automation/approvals/${selfCreated.body.id}/decide`)
      .set(auth(approverToken))
      .send({ decision: "APPROVE" });
    expect(selfApprove.status).toBe(403);

    const audit = await prisma.auditLog.findFirst({
      where: { action: "approval.decide", entityId: created.body.id },
    });
    expect(audit?.userId).toBe(approverId);

    const otherBranch = await api
      .post("/api/automation/approvals")
      .set(auth(adminToken))
      .send({ subject: `Other branch approval ${suffix}`, branchId: branchBId });
    expect(otherBranch.status).toBe(201);
    approvalIds.push(otherBranch.body.id);
    const cross = await api.get(`/api/automation/approvals`).set(auth(approverToken));
    expect(cross.status).toBe(200);
    expect(cross.body.every((item: { branchId: string }) => item.branchId === branchAId)).toBe(true);
  });

  it("executes due scheduled tasks idempotently and exposes explicit task runs", async () => {
    const rule = await createRule(managerToken, {
      name: `Scheduled ${suffix}`,
      trigger: "DRAFT_SYNC",
      conditions: { hours: 1 },
      actions: ["AUDIT_EVENT"],
    });
    const slot = new Date(Date.now() - 60_000);
    const created = await api
      .post("/api/automation/scheduled-tasks")
      .set(auth(managerToken))
      .send({ name: `Task ${suffix}`, ruleId: rule.id, cadence: "HOURLY", nextRunAt: slot.toISOString() });
    expect(created.status).toBe(201);
    taskIds.push(created.body.id);
    expect(Object.keys(created.body).sort()).toEqual(
      ["id", "name", "ruleId", "cadence", "nextRunAt", "enabled", "lastRunAt", "lastStatus"].sort()
    );

    const scheduler = app.get(AutomationSchedulerService);
    const executed = await scheduler.runDueTasks();
    expect(executed).toBeGreaterThanOrEqual(1);
    const runKey = `scheduled:${created.body.id}:${slot.toISOString()}`;
    const scheduledRun = await prisma.workflowRun.findUniqueOrThrow({ where: { runKey } });
    expect(scheduledRun.status).toBe("SUCCESS");

    const afterFirst = await prisma.scheduledTask.findUniqueOrThrow({ where: { id: created.body.id } });
    expect(afterFirst.lastRunAt).toBeTruthy();
    expect(afterFirst.nextRunAt.getTime()).toBeGreaterThan(slot.getTime());
    expect(advanceNextRun("HOURLY", slot, new Date()).getTime()).toBeGreaterThan(slot.getTime());

    await scheduler.runDueTasks();
    expect(await prisma.workflowRun.count({ where: { runKey } })).toBe(1);

    const explicit = await api.post(`/api/automation/scheduled-tasks/${created.body.id}/run`).set(auth(managerToken));
    expect(explicit.status).toBe(201);
    expect(explicit.body.ruleId).toBe(rule.id);
    const audit = await prisma.auditLog.findFirst({
      where: { action: "scheduledTask.run", entityId: created.body.id },
    });
    expect(audit?.userId).toBe(managerId);
  });

  it("retries only failed runs and records the retry", async () => {
    const rule = await createRule(managerToken, {
      name: `Retry ${suffix}`,
      trigger: "LOW_STOCK",
      conditions: { ingredientId: "ing-999-missing" },
      actions: ["AUDIT_EVENT", "RETRY_FAILED_JOB"],
    });
    const failed = await prisma.workflowRun.create({
      data: {
        ruleId: rule.id,
        branchId: branchAId,
        status: "FAILED",
        details: "[]",
        actorId: managerId,
        triggeredBy: "MANUAL",
        error: "seeded failed job",
      },
    });
    const res = await api.post(`/api/automation/rules/${rule.id}/run`).set(auth(managerToken));
    expect(res.status).toBe(201);
    const retry = await prisma.workflowRun.findUnique({ where: { runKey: `retry:${failed.id}` } });
    expect(retry).not.toBeNull();
    expect(retry?.retryOfRunId).toBe(failed.id);
    expect(retry?.triggeredBy).toBe("RETRY");
    const audit = await prisma.auditLog.findFirst({
      where: { action: "workflow.run", entityId: rule.id },
    });
    expect(audit).not.toBeNull();
  });

  it("lists branch-scoped runs and retries failed runs through the runs API", async () => {
    const listDenied = await api.get("/api/automation/runs").set(auth(cashierToken));
    expect(listDenied.status).toBe(403);
    const retryDenied = await api.post("/api/automation/runs/any-id/retry").set(auth(cashierToken));
    expect(retryDenied.status).toBe(403);

    const rule = await createRule(managerToken, {
      name: `Runs API ${suffix}`,
      trigger: "LOW_STOCK",
      conditions: { ingredientId: "ing-999-missing" },
      actions: ["AUDIT_EVENT"],
    });
    const failed = await prisma.workflowRun.create({
      data: {
        ruleId: rule.id,
        branchId: branchAId,
        status: "FAILED",
        details: "[]",
        error: "failed for retry endpoint",
        actorId: managerId,
        triggeredBy: "MANUAL",
      },
    });
    const success = await prisma.workflowRun.create({
      data: {
        ruleId: rule.id,
        branchId: branchAId,
        status: "SUCCESS",
        details: "[]",
        actorId: managerId,
        triggeredBy: "MANUAL",
      },
    });
    const otherRule = await createRule(adminToken, {
      name: `Runs API other branch ${suffix}`,
      trigger: "LOW_STOCK",
      actions: ["AUDIT_EVENT"],
      branchId: branchBId,
    });
    const otherFailed = await prisma.workflowRun.create({
      data: {
        ruleId: otherRule.id,
        branchId: branchBId,
        status: "FAILED",
        details: "[]",
        error: "other branch failure",
      },
    });

    const invalidStatus = await api
      .get("/api/automation/runs")
      .query({ status: "UNKNOWN" })
      .set(auth(managerToken));
    expect(invalidStatus.status).toBe(400);

    const listed = await api
      .get("/api/automation/runs")
      .query({ status: "FAILED", branchId: branchBId })
      .set(auth(managerToken));
    expect(listed.status).toBe(200);
    expect(listed.body.length).toBeGreaterThan(0);
    expect(Object.keys(listed.body[0]).sort()).toEqual(
      ["id", "ruleId", "status", "matched", "details", "error", "actorId", "createdAt", "finishedAt"].sort()
    );
    expect(listed.body.some((run: { id: string }) => run.id === failed.id)).toBe(true);
    expect(listed.body.some((run: { id: string }) => run.id === success.id)).toBe(false);
    expect(listed.body.some((run: { id: string }) => run.id === otherFailed.id)).toBe(false);
    const listedRows = await prisma.workflowRun.findMany({
      where: { id: { in: listed.body.map((run: { id: string }) => run.id) } },
    });
    expect(listedRows.every((row) => row.branchId === branchAId && row.status === "FAILED")).toBe(true);

    const adminList = await api
      .get("/api/automation/runs")
      .query({ branchId: branchBId })
      .set(auth(adminToken));
    expect(adminList.status).toBe(200);
    expect(adminList.body.some((run: { id: string }) => run.id === otherFailed.id)).toBe(true);

    const retried = await api.post(`/api/automation/runs/${failed.id}/retry`).set(auth(managerToken));
    expect(retried.status).toBe(201);
    expect(retried.body).toMatchObject({
      ruleId: rule.id,
      status: "SUCCESS",
      matched: 0,
      error: null,
      actorId: managerId,
    });
    const retryRow = await prisma.workflowRun.findUniqueOrThrow({ where: { id: retried.body.id } });
    expect(retryRow).toMatchObject({
      branchId: branchAId,
      runKey: `retry:${failed.id}`,
      retryOfRunId: failed.id,
      triggeredBy: "RETRY",
    });

    const replay = await api.post(`/api/automation/runs/${failed.id}/retry`).set(auth(managerToken));
    expect(replay.status).toBe(201);
    expect(replay.body.id).toBe(retried.body.id);

    const notFailed = await api.post(`/api/automation/runs/${success.id}/retry`).set(auth(managerToken));
    expect(notFailed.status).toBe(409);
    const crossBranch = await api.post(`/api/automation/runs/${otherFailed.id}/retry`).set(auth(managerToken));
    expect(crossBranch.status).toBe(403);
    const missing = await api.post("/api/automation/runs/missing-id/retry").set(auth(managerToken));
    expect(missing.status).toBe(404);

    const retryAudit = await prisma.auditLog.findFirst({
      where: { action: "workflow.retry", entityId: failed.id },
      orderBy: { createdAt: "desc" },
    });
    expect(retryAudit?.userId).toBe(managerId);
  });
});
