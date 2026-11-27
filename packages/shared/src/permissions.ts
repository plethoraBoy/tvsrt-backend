export const PERMISSIONS = {
  dashboard: { view: "dashboard.view" },
  orders: { view: "orders.view", create: "orders.create", update: "orders.update", cancel: "orders.cancel" },
  kitchen: { view: "kitchen.view", update: "kitchen.update" },
  menu: { view: "menu.view", manage: "menu.manage" },
  tables: { view: "tables.view", manage: "tables.manage" },
  inventory: { view: "inventory.view", manage: "inventory.manage" },
  customers: { view: "customers.view", manage: "customers.manage" },
  staff: {
    view: "staff.view",
    manage: "staff.manage",
    create: "staff.create",
    update: "staff.update",
    delete: "staff.delete",
  },
  reports: { view: "reports.view", export: "reports.export" },
  payments: { view: "payments.view", create: "payments.create", refund: "payments.refund", cashAdjust: "payments.cashAdjust" },
  settings: { view: "settings.view", manage: "settings.manage" },
  branches: { view: "branches.view", manage: "branches.manage" },
  roles: { view: "roles.view", create: "roles.create", update: "roles.update", delete: "roles.delete" },
  permissions: { view: "permissions.view" },
  audit: { view: "audit.view" },
  reservations: { view: "reservations.view", create: "reservations.create", update: "reservations.update", delete: "reservations.delete" },
  recipes: { view: "recipes.view", manage: "recipes.manage" },
  loyalty: { view: "loyalty.view", configure: "loyalty.configure" },
  waste: { view: "waste.view", create: "waste.create" },
  stations: { view: "stations.view", manage: "stations.manage" },
  drafts: { sync: "drafts.sync" },
  approvals: { manage: "approvals.manage" },
  automation: { view: "automation.view", manage: "automation.manage" },
  integrations: { view: "integrations.view", manage: "integrations.manage" },
  // Page-level access management. These keys reuse the existing Role/Permission
  // model; they do not introduce a second authorization system.
  access: {
    view: "access.view",
    assign: "access.assign",
    revoke: "access.revoke",
    export: "access.export",
  },
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS][keyof (typeof PERMISSIONS)[keyof typeof PERMISSIONS]];

/** Permissions that only a superadmin may hold, regardless of other grants. */
export const ADMIN_ONLY_PERMISSIONS: ReadonlySet<string> = new Set([
  PERMISSIONS.roles.view,
  PERMISSIONS.roles.create,
  PERMISSIONS.roles.update,
  PERMISSIONS.roles.delete,
  PERMISSIONS.permissions.view,
  PERMISSIONS.audit.view,
  PERMISSIONS.access.view,
  PERMISSIONS.access.assign,
  PERMISSIONS.access.revoke,
]);

/** Legacy "manage" grants also satisfy the granular view/create/update/delete checks. */
export const PERMISSION_ALIASES: Record<string, readonly string[]> = {
  [PERMISSIONS.menu.manage]: [PERMISSIONS.menu.view],
  [PERMISSIONS.tables.manage]: [PERMISSIONS.tables.view],
  [PERMISSIONS.inventory.manage]: [PERMISSIONS.inventory.view],
  [PERMISSIONS.customers.manage]: [PERMISSIONS.customers.view],
  [PERMISSIONS.staff.manage]: [
    PERMISSIONS.staff.view,
    PERMISSIONS.staff.create,
    PERMISSIONS.staff.update,
    PERMISSIONS.staff.delete,
  ],
  [PERMISSIONS.settings.manage]: [
    PERMISSIONS.settings.view,
    PERMISSIONS.approvals.manage,
    PERMISSIONS.automation.view,
    PERMISSIONS.automation.manage,
    PERMISSIONS.integrations.view,
    PERMISSIONS.integrations.manage,
  ],
  [PERMISSIONS.automation.manage]: [PERMISSIONS.automation.view],
  [PERMISSIONS.integrations.manage]: [PERMISSIONS.integrations.view],
  [PERMISSIONS.recipes.manage]: [PERMISSIONS.recipes.view],
  [PERMISSIONS.loyalty.configure]: [PERMISSIONS.loyalty.view],
  [PERMISSIONS.stations.manage]: [PERMISSIONS.stations.view],
};

export const ALL_PERMISSION_KEYS: readonly string[] = Object.values(PERMISSIONS).flatMap((group) =>
  Object.values(group),
);

export const OPERATIONAL_PERMISSION_KEYS: readonly string[] = ALL_PERMISSION_KEYS.filter(
  (permission) => !ADMIN_ONLY_PERMISSIONS.has(permission),
);

const all = OPERATIONAL_PERMISSION_KEYS;

export const ROLE_PERMISSIONS: Record<string, readonly string[]> = {
  SUPER_ADMIN: ["*"],
  // Alias kept so an explicitly named "SUPERADMIN" role behaves identically.
  SUPERADMIN: ["*"],
  RESTAURANT_OWNER: all.filter((permission) => !ADMIN_ONLY_PERMISSIONS.has(permission)),
  BRANCH_MANAGER: all.filter((permission) => permission !== "payments.cashAdjust"),
  CASHIER: [
    PERMISSIONS.dashboard.view,
    PERMISSIONS.orders.view,
    PERMISSIONS.orders.create,
    PERMISSIONS.orders.update,
    PERMISSIONS.tables.view,
    PERMISSIONS.menu.view,
    PERMISSIONS.customers.view,
    PERMISSIONS.customers.manage,
    PERMISSIONS.payments.view,
    PERMISSIONS.payments.create,
    PERMISSIONS.reports.view,
  ],
  WAITER: [
    PERMISSIONS.orders.view,
    PERMISSIONS.orders.create,
    PERMISSIONS.tables.view,
    PERMISSIONS.tables.manage,
    PERMISSIONS.menu.view,
    PERMISSIONS.kitchen.view,
    PERMISSIONS.reservations.view,
    PERMISSIONS.reservations.create,
  ],
  KITCHEN_STAFF: [
    PERMISSIONS.kitchen.view,
    PERMISSIONS.kitchen.update,
    PERMISSIONS.orders.view,
    PERMISSIONS.stations.view,
  ],
  INVENTORY_MANAGER: [
    PERMISSIONS.dashboard.view,
    PERMISSIONS.inventory.view,
    PERMISSIONS.inventory.manage,
    PERMISSIONS.menu.view,
    PERMISSIONS.reports.view,
    PERMISSIONS.reports.export,
    PERMISSIONS.recipes.view,
    PERMISSIONS.recipes.manage,
    PERMISSIONS.waste.view,
    PERMISSIONS.waste.create,
  ],
  ACCOUNTANT: [
    PERMISSIONS.dashboard.view,
    PERMISSIONS.payments.view,
    PERMISSIONS.payments.create,
    PERMISSIONS.reports.view,
    PERMISSIONS.reports.export,
    PERMISSIONS.customers.view,
    PERMISSIONS.audit.view,
    PERMISSIONS.loyalty.view,
  ],
};

function matches(granted: string, required: string): boolean {
  if (granted === "*") return true;
  if (granted === required) return true;
  if (granted.endsWith(".*")) return required.startsWith(granted.slice(0, -1));
  return false;
}

export function hasPermission(granted: readonly string[] | undefined, required: string): boolean {
  if (!granted) return false;
  return granted.some(
    (permission) =>
      matches(permission, required) ||
      (PERMISSION_ALIASES[permission] ?? []).some((alias) => matches(alias, required)),
  );
}

/**
 * Role names are stored as display strings ("Super Admin") but the permission
 * vocabulary uses uppercase keys ("SUPER_ADMIN"). Normalize both spellings.
 */
export function normalizeRoleName(roleName: string): string {
  return roleName
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function isSuperAdminRole(roleName: string | null | undefined): boolean {
  if (!roleName) return false;
  const normalized = normalizeRoleName(roleName);
  return normalized === "SUPER_ADMIN" || normalized === "SUPERADMIN";
}

export function permissionsForRole(roleName: string): string[] {
  const normalized = normalizeRoleName(roleName);
  return [...(ROLE_PERMISSIONS[normalized] ?? [])];
}
