import "reflect-metadata";
import express from "express";
import request from "supertest";
import { randomUUID } from "crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma.js";
import usersRouter from "../src/routes/users.js";
import { signAccess } from "../src/utils/jwt.js";

describe("legacy Express users API hardening", () => {
  const app = express();
  app.use(express.json());
  app.use("/api/users", usersRouter);

  const suffix = randomUUID().slice(0, 8);
  let mainBranchId: string;
  let otherBranchId: string;
  let roleId: string;
  let managerId: string;
  let adminId: string;
  let managerToken: string;
  let sameBranchUserId: string;
  let foreignUserId: string;
  const createdUserIds: string[] = [];
  const createdShiftIds: string[] = [];
  const createdAttendanceIds: string[] = [];

  beforeAll(async () => {
    mainBranchId = (await prisma.branch.findFirstOrThrow()).id;
    const restaurant = await prisma.restaurant.findFirstOrThrow();
    const otherBranch = await prisma.branch.create({
      data: { restaurantId: restaurant.id, name: `Legacy Branch ${suffix}`, code: `LEGACY-${suffix}` },
    });
    otherBranchId = otherBranch.id;

    const permission = await prisma.permission.findUniqueOrThrow({ where: { key: "manage_staff" } });
    const role = await prisma.role.create({
      data: {
        name: `Legacy Manager ${suffix}`,
        rolePerms: { create: { permissionId: permission.id } },
      },
    });
    roleId = role.id;

    const manager = await prisma.user.create({
      data: {
        name: "Legacy Manager",
        email: `legacy-manager-${suffix}@pos.com`,
        passwordHash: "test-hash",
        roleId,
        branchId: mainBranchId,
      },
    });
    managerId = manager.id;
    managerToken = signAccess({ sub: manager.id });

    adminId = (await prisma.user.findUniqueOrThrow({ where: { email: "admin@pos.com" } })).id;

    const sameBranch = await prisma.user.create({
      data: {
        name: "Same Branch Target",
        email: `legacy-same-${suffix}@pos.com`,
        passwordHash: "test-hash",
        roleId,
        branchId: mainBranchId,
      },
    });
    sameBranchUserId = sameBranch.id;

    const foreign = await prisma.user.create({
      data: {
        name: "Foreign Target",
        email: `legacy-foreign-${suffix}@pos.com`,
        passwordHash: "test-hash",
        roleId,
        branchId: otherBranchId,
      },
    });
    foreignUserId = foreign.id;

    createdUserIds.push(managerId, sameBranchUserId, foreignUserId);
  });

  afterAll(async () => {
    if (createdAttendanceIds.length) {
      await prisma.attendance.deleteMany({ where: { id: { in: createdAttendanceIds } } });
    }
    if (createdShiftIds.length) await prisma.shift.deleteMany({ where: { id: { in: createdShiftIds } } });
    if (createdUserIds.length) await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    await prisma.role.deleteMany({ where: { id: roleId } });
    await prisma.branch.deleteMany({ where: { id: otherBranchId } });
  });

  it("strips mass-assignment fields and pins branch on legacy staff creation", async () => {
    const attackerId = `legacy-attacker-${suffix}`;
    const response = await request(app)
      .post("/api/users")
      .set("Authorization", `Bearer ${managerToken}`)
      .send({
        id: attackerId,
        createdAt: "2000-01-01T00:00:00.000Z",
        deletedAt: "2000-01-01T00:00:00.000Z",
        passwordHash: "attacker-hash",
        name: "Legacy Created",
        email: `legacy-created-${suffix}@pos.com`,
        password: "password123",
        roleId,
        branchId: otherBranchId,
      });

    expect(response.status).toBe(201);
    expect(response.body.id).not.toBe(attackerId);
    expect(response.body).not.toHaveProperty("passwordHash");
    expect(response.body.branchId).toBe(mainBranchId);
    createdUserIds.push(response.body.id);

    const stored = await prisma.user.findUniqueOrThrow({ where: { id: response.body.id } });
    expect(stored.deletedAt).toBeNull();
    expect(stored.passwordHash).not.toBe("attacker-hash");
  });

  it("strips mass-assignment fields and keeps branch on legacy staff updates", async () => {
    const response = await request(app)
      .put(`/api/users/${sameBranchUserId}`)
      .set("Authorization", `Bearer ${managerToken}`)
      .send({
        id: "attacker-update",
        deletedAt: "2000-01-01T00:00:00.000Z",
        passwordHash: "attacker-hash",
        name: "Legacy Renamed",
        branchId: otherBranchId,
      });

    expect(response.status).toBe(200);
    expect(response.body).not.toHaveProperty("passwordHash");
    const stored = await prisma.user.findUniqueOrThrow({ where: { id: sameBranchUserId } });
    expect(stored.name).toBe("Legacy Renamed");
    expect(stored.branchId).toBe(mainBranchId);
    expect(stored.deletedAt).toBeNull();
  });

  it("blocks cross-branch staff management on the legacy API", async () => {
    const update = await request(app)
      .put(`/api/users/${foreignUserId}`)
      .set("Authorization", `Bearer ${managerToken}`)
      .send({ name: "Hacked" });
    const remove = await request(app)
      .delete(`/api/users/${foreignUserId}`)
      .set("Authorization", `Bearer ${managerToken}`);

    expect(update.status).toBe(403);
    expect(remove.status).toBe(403);
    expect(await prisma.user.findUniqueOrThrow({ where: { id: foreignUserId } })).toMatchObject({
      name: "Foreign Target",
      branchId: otherBranchId,
    });
  });

  it("derives the shift actor and branch from the JWT on the legacy API", async () => {
    const response = await request(app)
      .post("/api/users/shifts")
      .set("Authorization", `Bearer ${managerToken}`)
      .send({
        id: "attacker-shift",
        createdAt: "2000-01-01T00:00:00.000Z",
        userId: adminId,
        branchId: otherBranchId,
        startTime: "2030-01-01T00:00:00.000Z",
      });

    expect(response.status).toBe(201);
    expect(response.body.id).not.toBe("attacker-shift");
    createdShiftIds.push(response.body.id);
    const stored = await prisma.shift.findUniqueOrThrow({ where: { id: response.body.id } });
    expect(stored.userId).toBe(managerId);
    expect(stored.branchId).toBe(mainBranchId);
  });

  it("derives the attendance actor from the JWT on the legacy API", async () => {
    const response = await request(app)
      .post("/api/users/attendance/clock-in")
      .set("Authorization", `Bearer ${managerToken}`)
      .send({
        id: "attendance-attacker",
        userId: adminId,
        clockIn: "2030-01-02T00:00:00.000Z",
      });

    expect(response.status).toBe(201);
    expect(response.body.id).not.toBe("attendance-attacker");
    createdAttendanceIds.push(response.body.id);
    const stored = await prisma.attendance.findUniqueOrThrow({ where: { id: response.body.id } });
    expect(stored.userId).toBe(managerId);
  });

  it("scopes legacy list endpoints to the caller's branch and actor", async () => {
    const users = await request(app)
      .get("/api/users")
      .query({ branchId: otherBranchId })
      .set("Authorization", `Bearer ${managerToken}`);
    const shifts = await request(app)
      .get("/api/users/shifts")
      .query({ branchId: otherBranchId })
      .set("Authorization", `Bearer ${managerToken}`);
    const attendance = await request(app)
      .get("/api/users/attendance")
      .query({ userId: adminId })
      .set("Authorization", `Bearer ${managerToken}`);

    expect(users.status).toBe(200);
    expect(shifts.status).toBe(200);
    expect(attendance.status).toBe(200);
    expect(users.body.length).toBeGreaterThan(0);
    for (const user of users.body) expect(user.branchId).toBe(mainBranchId);
    for (const shift of shifts.body) expect(shift.branchId).toBe(mainBranchId);
    for (const record of attendance.body) expect(record.userId).toBe(managerId);
  });
});
