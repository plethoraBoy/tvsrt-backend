-- SQLite migration: business expansion (reorder points, stations, loyalty,
-- wastage ledger and offline POS drafts).

-- AlterTable
ALTER TABLE "Ingredient" ADD COLUMN "reorderPoint" DECIMAL NOT NULL DEFAULT 0;
ALTER TABLE "Ingredient" ADD COLUMN "leadTimeDays" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Supplier" ADD COLUMN "leadTimeDays" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "KitchenStation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "LoyaltyProgramConfig" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "restaurantId" TEXT NOT NULL DEFAULT 'default',
    "earnRate" DECIMAL NOT NULL DEFAULT 0.02,
    "redeemRate" DECIMAL NOT NULL DEFAULT 1,
    "minRedeemPoints" INTEGER NOT NULL DEFAULT 100,
    "expiryDays" INTEGER NOT NULL DEFAULT 365,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "WasteRecord" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "branchId" TEXT NOT NULL,
    "ingredientId" TEXT NOT NULL,
    "batchId" TEXT,
    "quantity" DECIMAL NOT NULL,
    "unitCost" DECIMAL NOT NULL DEFAULT 0,
    "reason" TEXT,
    "userId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WasteRecord_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "WasteRecord_ingredientId_fkey" FOREIGN KEY ("ingredientId") REFERENCES "Ingredient" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "WasteRecord_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "IngredientBatch" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "WasteRecord_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PosDraft" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "payload" TEXT NOT NULL,
    "branchId" TEXT,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PosDraft_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PosDraft_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "KitchenStation_code_key" ON "KitchenStation"("code");
CREATE INDEX "KitchenStation_active_sortOrder_idx" ON "KitchenStation"("active", "sortOrder");
CREATE UNIQUE INDEX "LoyaltyProgramConfig_restaurantId_key" ON "LoyaltyProgramConfig"("restaurantId");
CREATE UNIQUE INDEX "PosDraft_userId_key_key" ON "PosDraft"("userId", "key");
CREATE INDEX "WasteRecord_branchId_createdAt_idx" ON "WasteRecord"("branchId", "createdAt");
CREATE INDEX "WasteRecord_ingredientId_idx" ON "WasteRecord"("ingredientId");
