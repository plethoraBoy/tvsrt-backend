import { BadRequestException, ForbiddenException, UnauthorizedException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { assertBranchAccess, scopedBranchId } from "../common/branch-scope";
import type { AuthenticatedUser } from "../common/decorators/current-user.decorator";
import { parseJsonValue } from "../common/json-value";

export function requireActor(user: AuthenticatedUser | undefined): AuthenticatedUser {
  if (!user) throw new UnauthorizedException("Unauthorized");
  return user;
}

/** Resolve the single branch a write may touch; never trust caller actor IDs. */
export function requireWriteBranch(user: AuthenticatedUser | undefined, requested?: string): string {
  const actor = requireActor(user);
  const branchId = scopedBranchId(actor, requested);
  if (!branchId) throw new BadRequestException("branchId is required for this account");
  return branchId;
}

/** Resolve the branch filter for a read. Admins may omit it to read all branches. */
export function readBranchFilter(user: AuthenticatedUser | undefined, requested?: string): Prisma.StringFilter | string | undefined {
  const actor = requireActor(user);
  return scopedBranchId(actor, requested);
}

/** ID-driven routes return 403 for cross-branch access, avoiding silent leakage. */
export function assertRecordBranch(user: AuthenticatedUser | undefined, branchId: string | null | undefined): void {
  if (!branchId) throw new ForbiddenException("Record has no branch scope");
  assertBranchAccess(user, branchId);
}

/** Scheduled/retry runs have no HTTP actor but still carry a persisted branch. */
export function assertSystemBranch(branchId: string, recordBranchId: string): void {
  if (branchId !== recordBranchId) throw new ForbiddenException("Cross-branch access is forbidden");
}

export function parsedObject(raw: string | null | undefined): Record<string, unknown> {
  const value = parseJsonValue(raw);
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function parsedArray(raw: string | null | undefined): unknown[] {
  const value = parseJsonValue(raw);
  return Array.isArray(value) ? value : [];
}

export function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === "P2002";
}

export function iso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}
