import "reflect-metadata";
import { ForbiddenException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { describe, expect, it } from "vitest";
import { scopedBranchId } from "../src/nest/common/branch-scope.js";
import { PERMISSIONS_KEY } from "../src/nest/common/decorators/permissions.decorator.js";
import type { AuthenticatedUser } from "../src/nest/common/decorators/current-user.decorator.js";
import { PERMISSIONS } from "../src/nest/common/permissions.js";
import { CustomersController } from "../src/nest/customers/customers.controller.js";
import { OrdersController } from "../src/nest/orders/orders.controller.js";
import { PaymentsController } from "../src/nest/payments/payments.controller.js";
import { RolesController } from "../src/nest/roles/roles.controller.js";
import { UsersController } from "../src/nest/users/users.controller.js";

function actor(roleName: string, branchId: string | null = "branch-a"): AuthenticatedUser {
  return {
    id: "actor-1",
    email: "actor@pos.com",
    name: "Actor",
    roleId: "role-1",
    role: { id: "role-1", name: roleName },
    branchId,
  };
}

describe("branch scoping", () => {
  it("ignores a client-supplied branch for non-admin users", () => {
    expect(scopedBranchId(actor("CASHIER"), "branch-b")).toBe("branch-a");
  });

  it("rejects non-admin users with no assigned branch", () => {
    expect(() => scopedBranchId(actor("WAITER", null), "branch-b")).toThrow(ForbiddenException);
  });

  it("allows admins to keep an explicit branch", () => {
    expect(scopedBranchId(actor("SUPER_ADMIN", null), "branch-b")).toBe("branch-b");
  });
});

describe("controller permission metadata", () => {
  const reflector = new Reflector();
  const permissionsFor = (target: object, key: string | symbol) =>
    reflector.get<string[]>(PERMISSIONS_KEY, (target as any)[key]);

  it("requires payments.create to record a payment and payments.refund to refund", () => {
    expect(permissionsFor(PaymentsController.prototype, "record")).toContain(PERMISSIONS.payments.create);
    expect(permissionsFor(PaymentsController.prototype, "refund")).toContain(PERMISSIONS.payments.refund);
  });

  it("guards staff shifts, attendance and customer feedback", () => {
    expect(permissionsFor(UsersController.prototype, "shifts")).toContain(PERMISSIONS.staff.view);
    expect(permissionsFor(UsersController.prototype, "createShift")).toContain(PERMISSIONS.staff.manage);
    expect(permissionsFor(UsersController.prototype, "clockIn")).toContain(PERMISSIONS.staff.view);
    expect(permissionsFor(UsersController.prototype, "clockOut")).toContain(PERMISSIONS.staff.view);
    expect(permissionsFor(CustomersController.prototype, "feedback")).toContain(PERMISSIONS.customers.manage);
  });

  it("keeps order read/create routes permission-guarded", () => {
    expect(permissionsFor(OrdersController.prototype, "list")).toContain(PERMISSIONS.orders.view);
    expect(permissionsFor(OrdersController.prototype, "create")).toContain(PERMISSIONS.orders.create);
  });

  it("guards role management with superadmin-only permissions", () => {
    expect(permissionsFor(RolesController.prototype, "list")).toContain(PERMISSIONS.roles.view);
    expect(permissionsFor(RolesController.prototype, "permissions")).toContain(PERMISSIONS.permissions.view);
    expect(permissionsFor(RolesController.prototype, "create")).toContain(PERMISSIONS.roles.create);
    expect(permissionsFor(RolesController.prototype, "update")).toContain(PERMISSIONS.roles.update);
    expect(permissionsFor(RolesController.prototype, "setPermissions")).toContain(PERMISSIONS.roles.update);
    expect(permissionsFor(RolesController.prototype, "remove")).toContain(PERMISSIONS.roles.delete);
  });

  it("uses granular staff create/update/delete permissions", () => {
    expect(permissionsFor(UsersController.prototype, "create")).toContain(PERMISSIONS.staff.create);
    expect(permissionsFor(UsersController.prototype, "update")).toContain(PERMISSIONS.staff.update);
    expect(permissionsFor(UsersController.prototype, "remove")).toContain(PERMISSIONS.staff.delete);
  });
});
