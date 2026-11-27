-- SQLite migration: ingredient batch and expiry tracking.

-- CreateTable
CREATE TABLE "IngredientBatch" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "batchCode" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "ingredientId" TEXT NOT NULL,
    "quantity" DECIMAL NOT NULL DEFAULT 0,
    "expiryDate" DATETIME NOT NULL,
    "supplierId" TEXT,
    "purchaseOrderId" TEXT,
    "purchaseOrderItemId" TEXT,
    "unitCost" DECIMAL,
    "receivedAt" DATETIME,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "IngredientBatch_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "IngredientBatch_ingredientId_fkey" FOREIGN KEY ("ingredientId") REFERENCES "Ingredient" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "IngredientBatch_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "IngredientBatch_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "PurchaseOrder" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "IngredientBatch_purchaseOrderItemId_fkey" FOREIGN KEY ("purchaseOrderItemId") REFERENCES "PurchaseOrderItem" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "BatchUsage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "batchId" TEXT NOT NULL,
    "quantity" DECIMAL NOT NULL,
    "usageType" TEXT NOT NULL DEFAULT 'USAGE',
    "reason" TEXT,
    "userId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BatchUsage_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "IngredientBatch" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "IngredientBatch_branchId_ingredientId_batchCode_key" ON "IngredientBatch"("branchId", "ingredientId", "batchCode");
CREATE INDEX "IngredientBatch_branchId_expiryDate_idx" ON "IngredientBatch"("branchId", "expiryDate");
CREATE INDEX "IngredientBatch_ingredientId_expiryDate_idx" ON "IngredientBatch"("ingredientId", "expiryDate");
CREATE INDEX "IngredientBatch_supplierId_idx" ON "IngredientBatch"("supplierId");
CREATE INDEX "IngredientBatch_purchaseOrderId_idx" ON "IngredientBatch"("purchaseOrderId");
CREATE INDEX "BatchUsage_batchId_createdAt_idx" ON "BatchUsage"("batchId", "createdAt");
