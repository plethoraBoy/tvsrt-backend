import type { PrismaService } from "../prisma/prisma.service";
import {
  ADMIN_ONLY_PERMISSIONS,
  ALL_PERMISSION_KEYS,
  isSuperAdminRole,
  LEGACY_PERMISSION_MAP,
  PERMISSION_ALIASES,
  permissionsForRole,
} from "./permissions";

/**
 * Single source of truth for "what can this user actually do".
 *
 * Grants come from three layers, in increasing precedence:
 *   1. role  — existing static role matrix + DB RolePermission rows (group/admin role)
 *   2. branch — reused as the department/team scope
 *   3. user  — direct user override
 *
 * An explicit DENY at *any* layer wins over an ALLOW at every layer, including
 * the superadmin wildcard. This is deliberately conservative: a deny can never
 * be silently overridden by a lower-precedence allow. Page grants extend the
 * same permission vocabulary used by the existing @Permissions guards, so no
 * endpoint needs a second check.
 */
export async function resolveEffectivePermissions(
  prisma: PrismaService,
  roleId: string | undefined | null,
  roleName: string | null | undefined,
  userId?: string | null,
  branchId?: string | null,
): Promise<string[]> {
  const isSuperAdmin = isSuperAdminRole(roleName);
  const rolePermissions = roleId
    ? await prisma.rolePermission.findMany({
        where: { roleId },
        include: { permission: true },
      })
    : [];

  const rawGrants: string[] = [...permissionsForRole(roleName ?? "")];
  for (const row of rolePermissions) {
    rawGrants.push(row.permission.key);
    const legacy = LEGACY_PERMISSION_MAP[row.permission.key];
    if (legacy) rawGrants.push(legacy);
  }

  const effective = new Set<string>();
  for (const grant of rawGrants) {
    if (grant === "*") {
      for (const permission of ALL_PERMISSION_KEYS) {
        if (isSuperAdmin || !ADMIN_ONLY_PERMISSIONS.has(permission)) effective.add(permission);
      }
      // Only a real superadmin gets the wildcard itself; otherwise it would
      // bypass the admin-only checks in PermissionsGuard.
      if (isSuperAdmin) effective.add("*");
      continue;
    }
    if (!isSuperAdmin && ADMIN_ONLY_PERMISSIONS.has(grant)) continue;
    effective.add(grant);
    for (const alias of PERMISSION_ALIASES[grant] ?? []) effective.add(alias);
  }

  const pageGrants = await readPageGrants(prisma, { roleId, branchId, userId });
  if (pageGrants.length) {
    const allowed = new Set<string>();
    const denied = new Set<string>();
    for (const grant of pageGrants) {
      if (grant.effect === "DENY") {
        denied.add(grant.permissionKey);
        allowed.delete(grant.permissionKey);
      } else {
        // An ALLOW never clears a deny recorded at any other layer.
        allowed.add(grant.permissionKey);
      }
    }

    // A wildcard can no longer short-circuit an explicit deny. Expand it into
    // concrete keys first, then apply the deny set below.
    if (effective.delete("*")) {
      for (const permission of ALL_PERMISSION_KEYS) {
        if (isSuperAdmin || !ADMIN_ONLY_PERMISSIONS.has(permission)) effective.add(permission);
      }
    }

    for (const key of allowed) {
      if (!isSuperAdmin && ADMIN_ONLY_PERMISSIONS.has(key)) continue;
      effective.add(key);
      for (const alias of PERMISSION_ALIASES[key] ?? []) effective.add(alias);
    }
    for (const key of denied) {
      effective.delete(key);
      for (const alias of PERMISSION_ALIASES[key] ?? []) effective.delete(alias);
    }
  }

  return [...effective];
}

async function readPageGrants(
  prisma: PrismaService,
  subjects: { roleId?: string | null; branchId?: string | null; userId?: string | null },
): Promise<Array<{ permissionKey: string; effect: string }>> {
  const clauses: Array<Record<string, string>> = [];
  if (subjects.userId) clauses.push({ subjectType: "USER", subjectId: subjects.userId });
  if (subjects.branchId) clauses.push({ subjectType: "BRANCH", subjectId: subjects.branchId });
  if (subjects.roleId) clauses.push({ subjectType: "ROLE", subjectId: subjects.roleId });
  if (!clauses.length || !prisma.pageAccessGrant?.findMany) return [];
  // Unit tests use hand-built Prisma stubs; tolerate a missing delegate there.
  return prisma.pageAccessGrant.findMany({ where: { OR: clauses } });
}
