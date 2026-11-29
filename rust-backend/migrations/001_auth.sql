-- Identity schema for the Rust backend. Mirrors the columns used by the
-- original Prisma migrations (see git commit 94dc9e7^ for the full schema).
-- Applied at startup only when AUTO_MIGRATE=true.

CREATE TABLE IF NOT EXISTS "Role" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "Role_name_key" ON "Role"("name");

CREATE TABLE IF NOT EXISTS "Permission" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "Permission_key_key" ON "Permission"("key");

CREATE TABLE IF NOT EXISTS "RolePermission" (
    "roleId" TEXT NOT NULL,
    "permissionId" TEXT NOT NULL,
    PRIMARY KEY ("roleId", "permissionId"),
    CONSTRAINT "RolePermission_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "RolePermission_permissionId_fkey" FOREIGN KEY ("permissionId") REFERENCES "Permission" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "Restaurant" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "logoUrl" TEXT,
    "address" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "gstin" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE TABLE IF NOT EXISTS "Branch" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "restaurantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "address" TEXT,
    "phone" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Branch_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "phone" TEXT,
    "roleId" TEXT NOT NULL,
    "branchId" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "avatarUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "User_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "User_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "User_email_key" ON "User"("email");
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "username" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "User_username_key" ON "User"("username");
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "RefreshToken" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "jti" TEXT NOT NULL UNIQUE,
    "tokenHash" TEXT NOT NULL DEFAULT gen_random_uuid()::text UNIQUE,
    "familyId" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "ip" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RefreshToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- Databases created by the first version of this migration need the extra columns.
ALTER TABLE "RefreshToken" ADD COLUMN IF NOT EXISTS "id" TEXT DEFAULT gen_random_uuid()::text;
ALTER TABLE "RefreshToken" ADD COLUMN IF NOT EXISTS "tokenHash" TEXT DEFAULT gen_random_uuid()::text;
ALTER TABLE "RefreshToken" ADD COLUMN IF NOT EXISTS "familyId" TEXT DEFAULT gen_random_uuid()::text;
ALTER TABLE "RefreshToken" ADD COLUMN IF NOT EXISTS "ip" TEXT;
ALTER TABLE "RefreshToken" ADD COLUMN IF NOT EXISTS "userAgent" TEXT;

CREATE INDEX IF NOT EXISTS "RefreshToken_userId_idx" ON "RefreshToken"("userId");

-- Roles and permissions. The dotted keys mirror packages/shared/src/permissions.ts.
INSERT INTO "Role" ("id", "name", "description", "updatedAt") VALUES
    ('role-super-admin', 'Super Admin', 'Super Admin', CURRENT_TIMESTAMP),
    ('role-owner', 'Restaurant Owner', 'Restaurant Owner', CURRENT_TIMESTAMP),
    ('role-manager', 'Branch Manager', 'Branch Manager', CURRENT_TIMESTAMP),
    ('role-cashier', 'Cashier', 'Cashier', CURRENT_TIMESTAMP),
    ('role-waiter', 'Waiter', 'Waiter', CURRENT_TIMESTAMP),
    ('role-kitchen', 'Kitchen Staff', 'Kitchen Staff', CURRENT_TIMESTAMP),
    ('role-inventory', 'Inventory Manager', 'Inventory Manager', CURRENT_TIMESTAMP),
    ('role-accountant', 'Accountant', 'Accountant', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "Permission" ("id", "key", "label")
SELECT 'perm-' || key, key, key
FROM (VALUES
    ('dashboard.view'),
    ('orders.view'), ('orders.create'), ('orders.update'), ('orders.cancel'),
    ('kitchen.view'), ('kitchen.update'),
    ('menu.view'), ('menu.manage'),
    ('tables.view'), ('tables.manage'),
    ('inventory.view'), ('inventory.manage'),
    ('customers.view'), ('customers.manage'),
    ('staff.view'), ('staff.manage'), ('staff.create'), ('staff.update'), ('staff.delete'),
    ('reports.view'), ('reports.export'),
    ('payments.view'), ('payments.create'), ('payments.refund'), ('payments.cashAdjust'),
    ('settings.view'), ('settings.manage'),
    ('branches.view'), ('branches.manage'),
    ('roles.view'), ('roles.create'), ('roles.update'), ('roles.delete'),
    ('permissions.view'), ('audit.view'),
    ('reservations.view'), ('reservations.create'), ('reservations.update'), ('reservations.delete'),
    ('recipes.view'), ('recipes.manage'),
    ('loyalty.view'), ('loyalty.configure'),
    ('waste.view'), ('waste.create'),
    ('stations.view'), ('stations.manage'),
    ('drafts.sync'), ('approvals.manage'),
    ('automation.view'), ('automation.manage'),
    ('integrations.view'), ('integrations.manage'),
    ('access.view'), ('access.assign'), ('access.revoke'), ('access.export'),
    ('manage_menu'), ('manage_orders'), ('manage_tables'),
    ('manage_inventory'), ('manage_staff'), ('view_reports')
) AS keys(key)
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT 'role-super-admin', "id" FROM "Permission"
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

INSERT INTO "Restaurant" ("id", "name", "address", "phone", "gstin", "updatedAt")
VALUES ('restaurant-skyview', 'The Skyview Rooftop', 'Chennai, India', '9876543210', '33ABCDE1234F1Z5', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "Branch" ("id", "restaurantId", "name", "code", "updatedAt")
VALUES ('branch-main', 'restaurant-skyview', 'Main Branch', 'MAIN', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

-- Dev-only demo account. ON CONFLICT keeps any existing password intact.
INSERT INTO "User" ("id", "email", "name", "passwordHash", "roleId", "branchId", "updatedAt")
VALUES (
    'user-admin',
    'admin@pos.com',
    'Admin User',
    '$2b$12$ZpXAFMsUfzMd3uvEMNv59OGB9DLc4LYbNFWsssDrx8vSamvcn7Kwa',
    'role-super-admin',
    'branch-main',
    CURRENT_TIMESTAMP
)
ON CONFLICT ("id") DO NOTHING;
