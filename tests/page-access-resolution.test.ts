import { describe, expect, it } from "vitest";
import { resolveEffectivePermissions } from "../src/nest/common/effective-permissions.js";
import { PERMISSIONS } from "../src/nest/common/permissions.js";
import type { PrismaService } from "../src/nest/prisma/prisma.service.js";

/** Pure resolution test: no database is needed for the precedence rules. */
function stubPrisma(grants: Array<{ subjectType: string; subjectId: string; permissionKey: string; effect: string }>) {
  return {
    rolePermission: { findMany: async () => [] },
    pageAccessGrant: {
      findMany: async ({ where }: { where: { OR: Array<{ subjectType: string }> } }) =>
        grants.filter((grant) => where.OR.some((clause) => clause.subjectType === grant.subjectType)),
    },
  } as unknown as PrismaService;
}

describe("page access resolution order", () => {
  it("starts from role permissions", async () => {
    const resolved = await resolveEffectivePermissions(stubPrisma([]), "role-1", "Cashier", "user-1", "branch-1");
    expect(resolved).toContain(PERMISSIONS.orders.view);
    expect(resolved).toContain(PERMISSIONS.payments.create);
  });

  it("lets a branch grant add a permission the role does not have", async () => {
    const resolved = await resolveEffectivePermissions(
      stubPrisma([{
        subjectType: "BRANCH",
        subjectId: "branch-1",
        permissionKey: PERMISSIONS.reports.export,
        effect: "ALLOW",
      }]),
      "role-1",
      "Cashier",
      "user-1",
      "branch-1",
    );
    expect(resolved).toContain(PERMISSIONS.reports.export);
  });

  it("lets a user override win over branch and role, and deny win over allow", async () => {
    const resolved = await resolveEffectivePermissions(
      stubPrisma([
        { subjectType: "BRANCH", subjectId: "branch-1", permissionKey: PERMISSIONS.orders.view, effect: "ALLOW" },
        { subjectType: "USER", subjectId: "user-1", permissionKey: PERMISSIONS.orders.view, effect: "DENY" },
      ]),
      "role-1",
      "Cashier",
      "user-1",
      "branch-1",
    );
    expect(resolved).not.toContain(PERMISSIONS.orders.view);
  });

  it("does not let an explicit allow restore a denied key at a lower level", async () => {
    const resolved = await resolveEffectivePermissions(
      stubPrisma([
        { subjectType: "USER", subjectId: "user-1", permissionKey: PERMISSIONS.orders.view, effect: "DENY" },
        { subjectType: "ROLE", subjectId: "role-1", permissionKey: PERMISSIONS.orders.view, effect: "ALLOW" },
      ]),
      "role-1",
      "Cashier",
      "user-1",
      "branch-1",
    );
    expect(resolved).not.toContain(PERMISSIONS.orders.view);
  });

  it("expands the superadmin wildcard but still honours an explicit deny", async () => {
    const resolved = await resolveEffectivePermissions(
      stubPrisma([{
        subjectType: "USER",
        subjectId: "user-1",
        permissionKey: PERMISSIONS.orders.view,
        effect: "DENY",
      }]),
      "role-super",
      "Super Admin",
      "user-1",
      "branch-1",
    );
    expect(resolved).toContain(PERMISSIONS.roles.view);
    expect(resolved).not.toContain(PERMISSIONS.orders.view);
  });
});
