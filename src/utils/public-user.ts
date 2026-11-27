/**
 * Whitelisted user shape for identity endpoints. Never expose passwordHash,
 * roleId, internal timestamps or other Prisma internals from `/me`.
 */
export interface PublicUser {
  id: string;
  name: string;
  email: string;
  username: string | null;
  role: string | null;
  branchId: string | null;
  branchName: string | null;
}

/**
 * Safe Prisma projection for embedded user references in list endpoints.
 * Never replace this with `include: { user: true }`: that would serialize
 * `passwordHash` and `monthlySalary` to any caller with `staff.view`.
 */
export const PUBLIC_USER_SELECT = {
  id: true,
  name: true,
  email: true,
  username: true,
  role: { select: { id: true, name: true } },
  branch: { select: { id: true, name: true } },
} as const;

interface UserLike {
  id: string;
  name: string;
  email: string;
  username?: string | null;
  role?: unknown;
  branchId?: string | null;
  branchName?: string | null;
  branch?: { name?: string | null } | null;
}

export function toPublicUser(user: UserLike): PublicUser {
  const role =
    typeof user.role === "string"
      ? user.role
      : user.role && typeof user.role === "object" && "name" in user.role
        ? String((user.role as { name?: unknown }).name ?? null)
        : null;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    username: user.username ?? null,
    role,
    branchId: user.branchId ?? null,
    branchName: user.branchName ?? user.branch?.name ?? null,
  };
}
