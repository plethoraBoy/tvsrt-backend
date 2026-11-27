import { ALL_PERMISSION_KEYS, PERMISSIONS } from "./permissions";

/**
 * Page-level access vocabulary shared by the API and the admin matrix.
 *
 * These are *views* over the existing permission keys, not a second RBAC
 * system. A cell resolves to an existing permission key; the guard that
 * already protects the endpoint enforces it.
 */
export const PAGE_ACCESS_ACTIONS = [
  "view",
  "create",
  "edit",
  "delete",
  "approve",
  "assign",
  "revoke",
  "export",
] as const;
export type PageAccessAction = (typeof PAGE_ACCESS_ACTIONS)[number];

/**
 * USER is a direct user override, ROLE reuses the existing role/group model,
 * and BRANCH reuses the existing branch scope as the department/team scope.
 * Resolution precedence: USER > BRANCH > ROLE. An explicit DENY always wins.
 */
export const PAGE_ACCESS_SUBJECT_TYPES = ["USER", "ROLE", "BRANCH"] as const;
export type PageAccessSubjectType = (typeof PAGE_ACCESS_SUBJECT_TYPES)[number];

export const PAGE_ACCESS_EFFECTS = ["ALLOW", "DENY"] as const;
export type PageAccessEffect = (typeof PAGE_ACCESS_EFFECTS)[number];

/** One row per permission group; group keys are the existing page prefixes. */
export const PAGE_ACCESS_PAGES: readonly string[] = Object.keys(PERMISSIONS);

const GLOBAL_ACTION_KEYS: ReadonlySet<string> = new Set([
  PERMISSIONS.approvals.manage,
  PERMISSIONS.access.assign,
  PERMISSIONS.access.revoke,
  PERMISSIONS.access.export,
]);

/** Candidate keys in priority order. `manage` is the legacy alias for granular actions. */
function candidates(pageKey: string, action: PageAccessAction): string[] {
  switch (action) {
    case "view":
      return [`${pageKey}.view`, `${pageKey}.manage`];
    case "create":
      return [`${pageKey}.create`, `${pageKey}.manage`];
    case "edit":
      return [`${pageKey}.update`, `${pageKey}.manage`];
    case "delete":
      return [
        `${pageKey}.delete`,
        ...(pageKey === "orders" ? [PERMISSIONS.orders.cancel] : []),
        `${pageKey}.manage`,
      ];
    case "approve":
      return [PERMISSIONS.approvals.manage];
    case "assign":
      return [PERMISSIONS.access.assign];
    case "revoke":
      return [PERMISSIONS.access.revoke];
    case "export":
      return [`${pageKey}.export`, PERMISSIONS.access.export];
  }
}

/** Resolve a matrix cell to a real permission key, or undefined when N/A. */
export function permissionKeyForPage(
  pageKey: string,
  action: PageAccessAction,
  availableKeys: readonly string[] = ALL_PERMISSION_KEYS,
): string | undefined {
  const available = new Set(availableKeys);
  return candidates(pageKey, action).find((key) => available.has(key));
}

/** Backend validation: a page grant may only carry a key relevant to that page. */
export function isPageGrantKey(pageKey: string, permissionKey: string): boolean {
  if (!PAGE_ACCESS_PAGES.includes(pageKey)) return false;
  if (!ALL_PERMISSION_KEYS.includes(permissionKey)) return false;
  return permissionKey.startsWith(`${pageKey}.`) || GLOBAL_ACTION_KEYS.has(permissionKey);
}
