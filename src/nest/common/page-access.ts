import { ALL_PERMISSION_KEYS, PERMISSIONS } from "./permissions";

/** Backend copy of the shared page-access vocabulary (backend has no workspace deps). */
export const PAGE_ACCESS_ACTIONS = [
  "view", "create", "edit", "delete", "approve", "assign", "revoke", "export",
] as const;
export type PageAccessAction = (typeof PAGE_ACCESS_ACTIONS)[number];

/** USER > BRANCH > ROLE; an explicit DENY always wins over any ALLOW. */
export const PAGE_ACCESS_SUBJECT_TYPES = ["USER", "ROLE", "BRANCH"] as const;
export type PageAccessSubjectType = (typeof PAGE_ACCESS_SUBJECT_TYPES)[number];
export const PAGE_ACCESS_EFFECTS = ["ALLOW", "DENY"] as const;
export type PageAccessEffect = (typeof PAGE_ACCESS_EFFECTS)[number];

export const PAGE_ACCESS_PAGES: readonly string[] = Object.keys(PERMISSIONS);

const GLOBAL_ACTION_KEYS: ReadonlySet<string> = new Set([
  PERMISSIONS.approvals.manage,
  PERMISSIONS.access.assign,
  PERMISSIONS.access.revoke,
  PERMISSIONS.access.export,
]);

export function isPageGrantKey(pageKey: string, permissionKey: string): boolean {
  return (
    PAGE_ACCESS_PAGES.includes(pageKey) &&
    ALL_PERMISSION_KEYS.includes(permissionKey) &&
    (permissionKey.startsWith(`${pageKey}.`) || GLOBAL_ACTION_KEYS.has(permissionKey))
  );
}

export function isProtectedPageKey(pageKey: string, permissionKey: string): boolean {
  return pageKey === "roles" || (permissionKey.startsWith("access.") && permissionKey !== "access.export");
}
