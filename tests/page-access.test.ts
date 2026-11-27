import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createNestApp } from "../src/nest/main.js";
import { PrismaService } from "../src/nest/prisma/prisma.service.js";
import { resolveEffectivePermissions } from "../src/nest/common/effective-permissions.js";
import { PAGE_ACCESS_ACTIONS, PAGE_ACCESS_PAGES, isPageGrantKey } from "../src/nest/common/page-access.js";
import { PERMISSIONS } from "../src/nest/common/permissions.js";

/** Permission resolution and API enforcement for page-level access grants. */
describe("page-level access control", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let adminToken: string;
  let cashierToken: string;
  let cashierId: string;
  let cashierRoleId: string;
  let cashierBranchId: string | null;

  beforeAll(async () => {
    app = await createNestApp();
    await app.init();
    prisma = app.get(PrismaService);
    const admin = await request(app.getHttpServer())
      .post("/api/auth/login")
      .send({ identifier: "admin@pos.com", password: "password123" });
    expect(admin.status).toBe(200);
    adminToken = admin.body.accessToken;
    const cashier = await request(app.getHttpServer())
      .post("/api/auth/login")
      .send({ identifier: "cashier@pos.com", password: "password123" });
    expect(cashier.status).toBe(200);
    cashierToken = cashier.body.accessToken;
    const user = await prisma.user.findUniqueOrThrow({ where: { email: "cashier@pos.com" } });
    cashierId = user.id;
    cashierRoleId = user.roleId;
    cashierBranchId = user.branchId;
  });

  afterAll(async () => {
    await prisma.pageAccessGrant.deleteMany({ where: { subjectId: cashierId } });
    await app.close();
  });

  it("exposes the eight actions and the existing page prefixes", () => {
    expect(PAGE_ACCESS_ACTIONS).toEqual([
      "view", "create", "edit", "delete", "approve", "assign", "revoke", "export",
    ]);
    expect(PAGE_ACCESS_PAGES).toContain("orders");
    expect(PAGE_ACCESS_PAGES).toContain("reports");
    expect(isPageGrantKey("orders", "orders.view")).toBe(true);
    expect(isPageGrantKey("orders", "access.assign")).toBe(true);
    expect(isPageGrantKey("orders", "roles.view")).toBe(false);
  });

  it("resolves user overrides above branch and role, with explicit deny winning", async () => {
    const base = await resolveEffectivePermissions(prisma, cashierRoleId, "Cashier", cashierId, cashierBranchId);
    expect(base).toContain(PERMISSIONS.orders.view);

    await prisma.pageAccessGrant.create({
      data: {
        pageKey: "orders",
        permissionKey: PERMISSIONS.orders.view,
        subjectType: "BRANCH",
        subjectId: cashierBranchId!,
        effect: "ALLOW",
      },
    });
    await prisma.pageAccessGrant.create({
      data: {
        pageKey: "orders",
        permissionKey: PERMISSIONS.orders.view,
        subjectType: "USER",
        subjectId: cashierId,
        effect: "DENY",
      },
    });
    try {
      const resolved = await resolveEffectivePermissions(prisma, cashierRoleId, "Cashier", cashierId, cashierBranchId);
      expect(resolved).not.toContain(PERMISSIONS.orders.view);
    } finally {
      await prisma.pageAccessGrant.deleteMany({ where: { subjectId: cashierId } });
      await prisma.pageAccessGrant.deleteMany({
        where: { subjectType: "BRANCH", subjectId: cashierBranchId, permissionKey: PERMISSIONS.orders.view },
      });
    }
  });

  it("returns 403 on a guarded endpoint after a user-level deny and 200 after removal", async () => {
    const before = await request(app.getHttpServer())
      .get("/api/orders")
      .set("Authorization", `Bearer ${cashierToken}`);
    expect(before.status).toBe(200);

    const grant = await request(app.getHttpServer())
      .put("/api/page-access")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        entries: [{
          pageKey: "orders",
          permissionKey: PERMISSIONS.orders.view,
          subjectType: "USER",
          subjectId: cashierId,
          effect: "DENY",
        }],
      });
    expect(grant.status).toBe(200);

    // The guard re-reads grants on every request, so no token refresh is needed.
    const denied = await request(app.getHttpServer())
      .get("/api/orders")
      .set("Authorization", `Bearer ${cashierToken}`);
    expect(denied.status).toBe(403);

    const removed = await request(app.getHttpServer())
      .delete(`/api/page-access/${grant.body[0].id}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(removed.status).toBe(200);

    const after = await request(app.getHttpServer())
      .get("/api/orders")
      .set("Authorization", `Bearer ${cashierToken}`);
    expect(after.status).toBe(200);
  });

  it("rejects invalid grants and protects superadmin administrator access", async () => {
    const invalid = await request(app.getHttpServer())
      .put("/api/page-access")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ entries: [{ pageKey: "orders", permissionKey: "roles.view", subjectType: "USER", subjectId: cashierId, effect: "ALLOW" }] });
    expect(invalid.status).toBe(400);

    const admin = await prisma.user.findUniqueOrThrow({ where: { email: "admin@pos.com" } });
    const protectedGrant = await request(app.getHttpServer())
      .put("/api/page-access")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ entries: [{ pageKey: "roles", permissionKey: PERMISSIONS.roles.view, subjectType: "USER", subjectId: admin.id, effect: "DENY" }] });
    expect(protectedGrant.status).toBe(403);

    const nonAdmin = await request(app.getHttpServer())
      .get("/api/page-access")
      .set("Authorization", `Bearer ${cashierToken}`);
    expect(nonAdmin.status).toBe(403);
  });

  it("records permission changes in the audit log with before and after values", async () => {
    const grant = await request(app.getHttpServer())
      .put("/api/page-access")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        entries: [{
          pageKey: "reports",
          permissionKey: PERMISSIONS.reports.export,
          subjectType: "USER",
          subjectId: cashierId,
          effect: "ALLOW",
        }],
      });
    expect(grant.status).toBe(200);

    const history = await prisma.auditLog.findFirst({
      where: { entity: "PageAccessGrant", entityId: grant.body[0].id },
      orderBy: { createdAt: "desc" },
    });
    expect(history).toBeTruthy();
    expect(history?.action).toBe("PAGE_ACCESS.GRANT");
    expect(history?.after).toContain("ALLOW");

    await prisma.pageAccessGrant.deleteMany({ where: { subjectId: cashierId } });
  });
});
