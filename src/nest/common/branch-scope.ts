import { ForbiddenException } from "@nestjs/common";
import type { AuthenticatedUser } from "./decorators/current-user.decorator";
import { ADMIN_ROLES } from "./permissions";

/**
 * Resolve the branch a request is allowed to touch. Non-admin users are bound
 * to their assigned branch; a client-supplied branchId is ignored for them.
 */
export function scopedBranchId(
  user: AuthenticatedUser | undefined,
  requestedBranchId?: string
): string | undefined {
  if (!user) return requestedBranchId;
  const role = user.role?.name ?? "";
  if (ADMIN_ROLES.has(role) || ADMIN_ROLES.has(role.toUpperCase())) return requestedBranchId;
  if (!user.branchId) throw new ForbiddenException("No branch assigned to this account");
  return user.branchId;
}

/** Guard ID-driven routes so a branch-bound user cannot cross into another branch. */
export function assertBranchAccess(user: AuthenticatedUser | undefined, branchId?: string | null): void {
  if (!user) return;
  const role = user.role?.name ?? "";
  if (ADMIN_ROLES.has(role) || ADMIN_ROLES.has(role.toUpperCase())) return;
  if (!user.branchId) throw new ForbiddenException("No branch assigned to this account");
  if (branchId && branchId !== user.branchId) throw new ForbiddenException("Cross-branch access is forbidden");
}
