import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { resolveEffectivePermissions } from "../common/effective-permissions";
import { ADMIN_ONLY_PERMISSIONS, hasPermission, isSuperAdminRole } from "../common/permissions";
import type { PrismaService } from "../prisma/prisma.service";
import type { EnterpriseContext } from "./enterprise.context";
import type { EnterpriseDescriptor } from "./enterprise.registry";

/**
 * Dynamic, descriptor-driven RBAC. The global PermissionsGuard has no static
 * metadata on these routes; the per-key permission is resolved from Role
 * Management (plus the static role matrix) here instead.
 */
export async function assertEnterprisePermission(
  prisma: PrismaService,
  context: EnterpriseContext | undefined,
  descriptor: EnterpriseDescriptor
): Promise<void> {
  if (!context?.user) throw new UnauthorizedException("Unauthorized");
  const roleName = context.user.role?.name ?? "";
  const superAdmin = isSuperAdminRole(roleName);

  if (ADMIN_ONLY_PERMISSIONS.has(descriptor.permission) && !superAdmin) {
    throw new ForbiddenException("Superadmin access required");
  }
  if (descriptor.permission === "superadmin") {
    if (!superAdmin) throw new ForbiddenException("Superadmin access required");
    return;
  }
  if (descriptor.permission === "") return; // Action-only catalog entry; no data surface.

  const grants = await resolveEffectivePermissions(
    prisma,
    context.user.roleId,
    roleName,
    context.user.id,
    context.user.branchId,
  );
  if (!hasPermission(grants, descriptor.permission)) throw new ForbiddenException("Forbidden");
}
