import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import express from "express";
import { randomUUID } from "crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createNestApp } from "../src/nest/main.js";
import { PrismaService } from "../src/nest/prisma/prisma.service.js";
import authRouter from "../src/routes/auth.js";
import usersRouter from "../src/routes/users.js";
import { hashPassword } from "../src/utils/password.js";

describe("E1 authentication and session security", () => {
  let app: INestApplication;
  let server: ReturnType<INestApplication["getHttpServer"]>;
  let prisma: PrismaService;
  let expressApp: express.Express;

  const suffix = randomUUID().slice(0, 8);
  const createdUserIds: string[] = [];
  const createdRoleIds: string[] = [];

  const uniqueEmail = (label: string) => `e1-${label}-${suffix}@pos.com`;

  beforeAll(async () => {
    app = await createNestApp();
    await app.init();
    server = app.getHttpServer();
    prisma = app.get(PrismaService);

    expressApp = express();
    expressApp.use(express.json());
    expressApp.use("/api/auth", authRouter);
    expressApp.use("/api/users", usersRouter);
  });

  afterAll(async () => {
    if (createdUserIds.length) {
      await prisma.refreshToken.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.passwordResetOtp.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.auditLog.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    if (createdRoleIds.length) await prisma.role.deleteMany({ where: { id: { in: createdRoleIds } } });
    await app.close();
  });

  async function createUser(label: string, options: { active?: boolean; roleId?: string } = {}) {
    const cashierRole = await prisma.role.findUniqueOrThrow({ where: { name: "Cashier" } });
    const branch = await prisma.branch.findFirstOrThrow();
    const userSuffix = `${suffix}-${randomUUID().slice(0, 8)}`;
    const user = await prisma.user.create({
      data: {
        name: `E1 ${label}`,
        email: `e1-${label}-${userSuffix}@pos.com`,
        username: `e1-${label}-${userSuffix}`,
        passwordHash: await hashPassword("password123"),
        roleId: options.roleId ?? cashierRole.id,
        branchId: branch.id,
        active: options.active ?? true,
      },
    });
    createdUserIds.push(user.id);
    return user;
  }

  async function createStaffViewer() {
    const permission = await prisma.permission.findUniqueOrThrow({ where: { key: "staff.view" } });
    const role = await prisma.role.create({
      data: {
        name: `E1 Staff Viewer ${suffix}-${randomUUID().slice(0, 8)}`,
        rolePerms: { create: { permissionId: permission.id } },
      },
    });
    createdRoleIds.push(role.id);
    return createUser("staff-viewer", { roleId: role.id });
  }

  it("authenticates valid credentials with effective role, permissions and branch scope", async () => {
    const admin = await request(server)
      .post("/api/auth/login")
      .send({ identifier: "admin@pos.com", password: "password123" });
    expect(admin.status).toBe(200);
    expect(admin.body.accessToken).toBeTruthy();
    expect(admin.body.refreshToken).toBeTruthy();
    expect(admin.body.user.role).toBe("Super Admin");
    expect(admin.body.user.permissions).toContain("staff.view");
    expect(admin.body.user.permissions).toContain("roles.view");

    const cashier = await request(server)
      .post("/api/auth/login")
      .send({ identifier: "cashier@pos.com", password: "password123" });
    expect(cashier.status).toBe(200);
    expect(cashier.body.user.role).toBe("Cashier");
    expect(cashier.body.user.branchId).toBeTruthy();
    expect(cashier.body.user.permissions).toContain("orders.create");
    expect(cashier.body.user.permissions).not.toContain("roles.view");
  });

  it("returns controlled, non-revealing errors for empty and invalid credentials", async () => {
    const empty = await request(server).post("/api/auth/login").send({});
    expect([400, 422]).toContain(empty.status);
    expect(JSON.stringify(empty.body)).not.toMatch(/at |stack|Prisma|ECONN/i);

    const wrongPassword = await request(server)
      .post("/api/auth/login")
      .send({ identifier: "admin@pos.com", password: "definitely-wrong" });
    const unknownIdentifier = await request(server)
      .post("/api/auth/login")
      .send({ identifier: uniqueEmail("unknown"), password: "password123" });

    expect(wrongPassword.status).toBe(401);
    expect(unknownIdentifier.status).toBe(401);
    expect(wrongPassword.body.message).toBe(unknownIdentifier.body.message);
    expect(wrongPassword.body.message).toBe("The email or password is incorrect.");
    expect(JSON.stringify(wrongPassword.body)).not.toMatch(/stack|Prisma|bcrypt|ECONN/i);
  });

  it("rejects a disabled account with the same generic failure and records an internal audit event", async () => {
    const user = await createUser("disabled", { active: false });
    const login = await request(server)
      .post("/api/auth/login")
      .send({ identifier: user.email, password: "password123" });
    expect(login.status).toBe(401);
    expect(login.body.message).toBe("The email or password is incorrect.");

    const auditRow = await prisma.auditLog.findFirst({
      where: { action: "LOGIN_FAILED", entityId: user.id },
      orderBy: { createdAt: "desc" },
    });
    expect(auditRow?.details).toContain("inactive");
  });

  it("locks an account bucket after repeated failures even when the next password is correct", async () => {
    const user = await createUser("locked");
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const failed = await request(server)
        .post("/api/auth/login")
        .send({ identifier: user.email, password: "wrong-password" });
      expect(failed.status).toBe(401);
    }
    const locked = await request(server)
      .post("/api/auth/login")
      .send({ identifier: user.email, password: "password123" });
    expect(locked.status).toBe(429);
    expect(locked.body.message).toBe("The email or password is incorrect.");

    const blockEvent = await prisma.auditLog.findFirst({
      where: { action: "LOGIN_BLOCKED", details: { contains: user.email } },
    });
    expect(blockEvent).not.toBeNull();
  });

  it("rotates refresh tokens after login and revokes the family on reuse", async () => {
    const login = await request(server)
      .post("/api/auth/login")
      .send({ identifier: "admin@pos.com", password: "password123" });
    expect(login.status).toBe(200);

    const rotated = await request(server)
      .post("/api/auth/refresh")
      .send({ refreshToken: login.body.refreshToken });
    expect(rotated.status).toBe(200);
    expect(rotated.body.refreshToken).not.toBe(login.body.refreshToken);
    expect(rotated.body.accessToken).toBeTruthy();

    const reuse = await request(server)
      .post("/api/auth/refresh")
      .send({ refreshToken: login.body.refreshToken });
    expect(reuse.status).toBe(401);

    const rotatedAfterReuse = await request(server)
      .post("/api/auth/refresh")
      .send({ refreshToken: rotated.body.refreshToken });
    expect(rotatedAfterReuse.status).toBe(401);
  });

  it("invalidates the refresh family on logout and keeps protected APIs guarded", async () => {
    const login = await request(server)
      .post("/api/auth/login")
      .send({ identifier: "admin@pos.com", password: "password123" });
    expect(login.status).toBe(200);

    const logout = await request(server)
      .post("/api/auth/logout")
      .send({ refreshToken: login.body.refreshToken });
    expect(logout.status).toBe(200);

    const refresh = await request(server)
      .post("/api/auth/refresh")
      .send({ refreshToken: login.body.refreshToken });
    expect(refresh.status).toBe(401);

    const unauthenticated = await request(server).get("/api/users");
    expect(unauthenticated.status).toBe(401);

    const cashier = await request(server)
      .post("/api/auth/login")
      .send({ identifier: "cashier@pos.com", password: "password123" });
    const roles = await request(server)
      .get("/api/roles")
      .set("Authorization", `Bearer ${cashier.body.accessToken}`);
    expect(roles.status).toBe(403);

    const staffViewer = await createStaffViewer();
    const viewerLogin = await request(server)
      .post("/api/auth/login")
      .send({ identifier: staffViewer.email, password: "password123" });
    expect(viewerLogin.status).toBe(200);
    const staff = await request(server)
      .get("/api/users")
      .query({ branchId: "other-branch" })
      .set("Authorization", `Bearer ${viewerLogin.body.accessToken}`);
    expect(staff.status).toBe(200);
    for (const row of staff.body) expect(row.branchId).toBe(staffViewer.branchId);
    for (const row of staff.body) expect(row).not.toHaveProperty("passwordHash");
  });

  it("denies role administration and scopes staff reads on the legacy Express RBAC guards", async () => {
    const staffViewer = await createStaffViewer();
    const viewer = await request(expressApp)
      .post("/api/auth/login")
      .send({ identifier: staffViewer.email, password: "password123" });
    expect(viewer.status).toBe(200);

    const roles = await request(expressApp)
      .get("/api/users/roles")
      .set("Authorization", `Bearer ${viewer.body.accessToken}`);
    expect(roles.status).toBe(403);

    const list = await request(expressApp)
      .get("/api/users")
      .set("Authorization", `Bearer ${viewer.body.accessToken}`);
    expect(list.status).toBe(200);
    for (const row of list.body) expect(row.branchId).toBe(staffViewer.branchId);
    for (const row of list.body) expect(row).not.toHaveProperty("passwordHash");
  });

  it("converts an unexpected credential-store failure into a controlled generic login error", async () => {
    const identifier = uniqueEmail("timeout");
    const findFirst = vi
      .spyOn(prisma.user, "findFirst")
      .mockRejectedValueOnce(new Error("simulated Prisma timeout"));
    try {
      const response = await request(server)
        .post("/api/auth/login")
        .send({ identifier, password: "password123" });
      expect(response.status).toBe(401);
      expect(response.body.message).toBe("The email or password is incorrect.");
      expect(response.text).not.toMatch(/stack|Prisma|timeout|ECONN|at async/i);
    } finally {
      findFirst.mockRestore();
    }
  });

  it("keeps malformed and concurrent login attempts inside controlled status codes", async () => {
    const malformed = [
      {},
      null,
      "probe",
      [],
      { identifier: 123, password: "password123" },
      { identifier: { nested: true }, password: "password123" },
      { identifier: "admin@pos.com", password: 12345678 },
      { identifier: "admin@pos.com", password: "short" },
    ];
    const responses = await Promise.all(
      malformed.map((body) => request(expressApp).post("/api/auth/login").send(body)),
    );
    for (const response of responses) {
      expect([400, 401]).toContain(response.status);
      expect(response.text).not.toMatch(/stack|Prisma|ECONN|at async/i);
    }

    const concurrent = await Promise.all(
      Array.from({ length: 12 }, () =>
        request(expressApp)
          .post("/api/auth/login")
          .send({ identifier: "admin@pos.com", password: "password123" }),
      ),
    );
    for (const response of concurrent) expect(response.status).toBe(200);
  });
});
