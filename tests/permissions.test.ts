import "reflect-metadata";
import { ForbiddenException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { Test, type TestingModule } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { APPROVAL_DECIDE_PERMISSION } from "../src/nest/automation/automation.schemas.js";
import { PERMISSIONS_KEY } from "../src/nest/common/decorators/permissions.decorator.js";
import { PermissionsGuard } from "../src/nest/common/guards/permissions.guard.js";
import { hasPermission, isSuperAdminRole, PERMISSIONS, ROLE_PERMISSIONS } from "../src/nest/common/permissions.js";
import { PrismaModule } from "../src/nest/prisma/prisma.module.js";
import { PrismaService } from "../src/nest/prisma/prisma.service.js";

class TestController {
  handler() {}
}

function contextFor(user: unknown): any {
  return {
    getHandler: () => TestController.prototype.handler,
    getClass: () => TestController,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  };
}

describe("RBAC permissions guard", () => {
  let moduleRef: TestingModule;
  let prisma: PrismaService;
  let guard: PermissionsGuard;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({ imports: [PrismaModule] }).compile();
    prisma = moduleRef.get(PrismaService);
    guard = new PermissionsGuard(new Reflector(), prisma);
    Reflect.defineMetadata(PERMISSIONS_KEY, [PERMISSIONS.menu.manage], TestController.prototype.handler);
  });

  afterAll(async () => {
    await moduleRef.close();
  });

  it("allows admins to manage the menu", async () => {
    const admin = await prisma.user.findUniqueOrThrow({
      where: { email: "admin@pos.com" },
      include: { role: true },
    });
    await expect(guard.canActivate(contextFor(admin))).resolves.toBe(true);
  });

  it("denies cashiers access to menu management", async () => {
    const cashier = await prisma.user.findUniqueOrThrow({
      where: { email: "cashier@pos.com" },
      include: { role: true },
    });
    await expect(guard.canActivate(contextFor(cashier))).rejects.toThrow(ForbiddenException);
  });

  it("allows cashiers to create orders", async () => {
    const cashier = await prisma.user.findUniqueOrThrow({
      where: { email: "cashier@pos.com" },
      include: { role: true },
    });
    Reflect.defineMetadata(PERMISSIONS_KEY, [PERMISSIONS.orders.create], TestController.prototype.handler);
    await expect(guard.canActivate(contextFor(cashier))).resolves.toBe(true);
  });

  it("restricts role management to superadmins", async () => {
    const ownerRole = await prisma.role.findUniqueOrThrow({ where: { name: "Restaurant Owner" } });
    const owner = {
      id: "owner-1",
      email: "owner@pos.com",
      name: "Owner",
      roleId: ownerRole.id,
      role: { id: ownerRole.id, name: "Restaurant Owner" },
      branchId: null,
    };
    Reflect.defineMetadata(PERMISSIONS_KEY, [PERMISSIONS.roles.view], TestController.prototype.handler);
    await expect(guard.canActivate(contextFor(owner))).rejects.toThrow("Superadmin access required");

    const admin = await prisma.user.findUniqueOrThrow({
      where: { email: "admin@pos.com" },
      include: { role: true },
    });
    await expect(guard.canActivate(contextFor(admin))).resolves.toBe(true);
  });

  it("treats a legacy staff.manage grant as granular staff grants", () => {
    expect(hasPermission(["staff.manage"], PERMISSIONS.staff.create)).toBe(true);
    expect(hasPermission(["staff.manage"], PERMISSIONS.staff.delete)).toBe(true);
    expect(hasPermission(["staff.view"], PERMISSIONS.staff.delete)).toBe(false);
  });

  it("registers approval decisions for admin roles without granting them to cashiers", () => {
    expect(PERMISSIONS.approvals.manage).toBe(APPROVAL_DECIDE_PERMISSION);
    expect(hasPermission(ROLE_PERMISSIONS.SUPER_ADMIN, APPROVAL_DECIDE_PERMISSION)).toBe(true);
    expect(hasPermission(ROLE_PERMISSIONS.RESTAURANT_OWNER, APPROVAL_DECIDE_PERMISSION)).toBe(true);
    expect(hasPermission(ROLE_PERMISSIONS.BRANCH_MANAGER, APPROVAL_DECIDE_PERMISSION)).toBe(true);
    expect(hasPermission(ROLE_PERMISSIONS.CASHIER, APPROVAL_DECIDE_PERMISSION)).toBe(false);
    expect(hasPermission([PERMISSIONS.settings.manage], APPROVAL_DECIDE_PERMISSION)).toBe(true);
    expect(hasPermission([PERMISSIONS.settings.view], APPROVAL_DECIDE_PERMISSION)).toBe(false);
  });

  it("normalizes superadmin role spellings", () => {
    expect(isSuperAdminRole("Super Admin")).toBe(true);
    expect(isSuperAdminRole("SUPERADMIN")).toBe(true);
    expect(isSuperAdminRole("Cashier")).toBe(false);
  });
});
