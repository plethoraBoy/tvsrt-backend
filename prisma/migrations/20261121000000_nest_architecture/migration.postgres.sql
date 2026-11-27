-- PostgreSQL equivalent of migration.sql. Apply manually to a PostgreSQL
-- database after 20261120205845_init/migration.postgres.sql.

-- AlterTable
ALTER TABLE "AuditLog" ADD COLUMN "after" TEXT;
ALTER TABLE "AuditLog" ADD COLUMN "before" TEXT;
ALTER TABLE "AuditLog" ADD COLUMN "ip" TEXT;
ALTER TABLE "AuditLog" ADD COLUMN "userAgent" TEXT;

ALTER TABLE "Branch" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "MenuCategory" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "Restaurant" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN "lastLoginAt" TIMESTAMP(3);
ALTER TABLE "Customer" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "MenuItem" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN "deletedAt" TIMESTAMP(3);

-- The SQLite migration recreated these tables to switch REAL columns to
-- DECIMAL. PostgreSQL can widen them in place, so no data copy is needed.
ALTER TABLE "Addon" ALTER COLUMN "price" TYPE DECIMAL(12,2);
ALTER TABLE "Customer" ALTER COLUMN "loyaltyPoints" TYPE DECIMAL(12,2);
ALTER TABLE "Discount" ALTER COLUMN "value" TYPE DECIMAL(12,2);
ALTER TABLE "Ingredient" ALTER COLUMN "minStock" TYPE DECIMAL(12,2);
ALTER TABLE "Ingredient" ALTER COLUMN "costPerUnit" TYPE DECIMAL(12,2);
ALTER TABLE "Inventory" ALTER COLUMN "quantity" TYPE DECIMAL(12,2);
ALTER TABLE "Invoice" ALTER COLUMN "cgst" TYPE DECIMAL(12,2);
ALTER TABLE "Invoice" ALTER COLUMN "sgst" TYPE DECIMAL(12,2);
ALTER TABLE "Invoice" ALTER COLUMN "igst" TYPE DECIMAL(12,2);
ALTER TABLE "Invoice" ALTER COLUMN "subtotal" TYPE DECIMAL(12,2);
ALTER TABLE "Invoice" ALTER COLUMN "total" TYPE DECIMAL(12,2);
ALTER TABLE "LoyaltyTransaction" ALTER COLUMN "points" TYPE DECIMAL(12,2);
ALTER TABLE "MenuItem" ALTER COLUMN "price" TYPE DECIMAL(12,2);
ALTER TABLE "MenuItem" ALTER COLUMN "cost" TYPE DECIMAL(12,2);
ALTER TABLE "MenuItem" ALTER COLUMN "taxRate" TYPE DECIMAL(12,2);
ALTER TABLE "MenuVariant" ALTER COLUMN "priceDelta" TYPE DECIMAL(12,2);
ALTER TABLE "Order" ALTER COLUMN "subtotal" TYPE DECIMAL(12,2);
ALTER TABLE "Order" ALTER COLUMN "discount" TYPE DECIMAL(12,2);
ALTER TABLE "Order" ALTER COLUMN "tax" TYPE DECIMAL(12,2);
ALTER TABLE "Order" ALTER COLUMN "serviceCharge" TYPE DECIMAL(12,2);
ALTER TABLE "Order" ALTER COLUMN "deliveryCharge" TYPE DECIMAL(12,2);
ALTER TABLE "Order" ALTER COLUMN "total" TYPE DECIMAL(12,2);
ALTER TABLE "OrderItem" ALTER COLUMN "unitPrice" TYPE DECIMAL(12,2);
ALTER TABLE "OrderItem" ALTER COLUMN "discount" TYPE DECIMAL(12,2);
ALTER TABLE "OrderItem" ALTER COLUMN "tax" TYPE DECIMAL(12,2);
ALTER TABLE "OrderItem" ALTER COLUMN "total" TYPE DECIMAL(12,2);
ALTER TABLE "OrderItemAddon" ALTER COLUMN "price" TYPE DECIMAL(12,2);
ALTER TABLE "Payment" ALTER COLUMN "amount" TYPE DECIMAL(12,2);
ALTER TABLE "PurchaseOrder" ALTER COLUMN "total" TYPE DECIMAL(12,2);
ALTER TABLE "PurchaseOrderItem" ALTER COLUMN "quantity" TYPE DECIMAL(12,2);
ALTER TABLE "PurchaseOrderItem" ALTER COLUMN "unitCost" TYPE DECIMAL(12,2);
ALTER TABLE "PurchaseOrderItem" ALTER COLUMN "receivedQty" TYPE DECIMAL(12,2);
ALTER TABLE "RecipeItem" ALTER COLUMN "quantity" TYPE DECIMAL(12,2);
ALTER TABLE "Refund" ALTER COLUMN "amount" TYPE DECIMAL(12,2);
ALTER TABLE "Shift" ALTER COLUMN "openingCash" TYPE DECIMAL(12,2);
ALTER TABLE "Shift" ALTER COLUMN "closingCash" TYPE DECIMAL(12,2);
ALTER TABLE "StockAdjustment" ALTER COLUMN "quantity" TYPE DECIMAL(12,2);
ALTER TABLE "TaxConfig" ALTER COLUMN "cgst" TYPE DECIMAL(12,2);
ALTER TABLE "TaxConfig" ALTER COLUMN "sgst" TYPE DECIMAL(12,2);
ALTER TABLE "TaxConfig" ALTER COLUMN "igst" TYPE DECIMAL(12,2);
ALTER TABLE "TaxConfig" ALTER COLUMN "serviceCharge" TYPE DECIMAL(12,2);

-- CreateTable
CREATE TABLE "RefreshToken" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "jti" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "ip" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RefreshToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "IdempotencyKey" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "scope" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "resourceId" TEXT,
    "response" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3)
);

-- CreateIndex
CREATE UNIQUE INDEX "RefreshToken_jti_key" ON "RefreshToken"("jti");
CREATE UNIQUE INDEX "RefreshToken_tokenHash_key" ON "RefreshToken"("tokenHash");
CREATE INDEX "RefreshToken_userId_idx" ON "RefreshToken"("userId");
CREATE INDEX "RefreshToken_familyId_idx" ON "RefreshToken"("familyId");
CREATE INDEX "RefreshToken_expiresAt_idx" ON "RefreshToken"("expiresAt");

CREATE INDEX "IdempotencyKey_expiresAt_idx" ON "IdempotencyKey"("expiresAt");
CREATE UNIQUE INDEX "IdempotencyKey_scope_key_key" ON "IdempotencyKey"("scope", "key");

CREATE INDEX "AuditLog_entity_entityId_idx" ON "AuditLog"("entity", "entityId");
CREATE INDEX "AuditLog_userId_createdAt_idx" ON "AuditLog"("userId", "createdAt");
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

CREATE INDEX "Branch_restaurantId_idx" ON "Branch"("restaurantId");
CREATE INDEX "Branch_code_idx" ON "Branch"("code");

CREATE INDEX "KitchenTicket_orderId_idx" ON "KitchenTicket"("orderId");
CREATE INDEX "KitchenTicket_status_station_idx" ON "KitchenTicket"("status", "station");

CREATE INDEX "MenuCategory_parentId_idx" ON "MenuCategory"("parentId");
CREATE INDEX "MenuCategory_active_idx" ON "MenuCategory"("active");

CREATE INDEX "Reservation_time_status_idx" ON "Reservation"("time", "status");
CREATE INDEX "Reservation_tableId_idx" ON "Reservation"("tableId");

CREATE INDEX "User_active_deletedAt_idx" ON "User"("active", "deletedAt");
CREATE INDEX "User_branchId_idx" ON "User"("branchId");
