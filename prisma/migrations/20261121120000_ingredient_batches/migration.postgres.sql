-- PostgreSQL equivalent of migration.sql. Apply manually to a PostgreSQL
-- database created from database/schema.postgres.prisma.

-- CreateTable
CREATE TABLE "IngredientBatch" (
    "id" TEXT NOT NULL,
    "batchCode" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "ingredientId" TEXT NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "expiryDate" TIMESTAMP(3) NOT NULL,
    "supplierId" TEXT,
    "purchaseOrderId" TEXT,
    "purchaseOrderItemId" TEXT,
    "unitCost" DECIMAL(12,2),
    "receivedAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "IngredientBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BatchUsage" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL,
    "usageType" TEXT NOT NULL DEFAULT 'USAGE',
    "reason" TEXT,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BatchUsage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "IngredientBatch_branchId_ingredientId_batchCode_key" ON "IngredientBatch"("branchId", "ingredientId", "batchCode");
CREATE INDEX "IngredientBatch_branchId_expiryDate_idx" ON "IngredientBatch"("branchId", "expiryDate");
CREATE INDEX "IngredientBatch_ingredientId_expiryDate_idx" ON "IngredientBatch"("ingredientId", "expiryDate");
CREATE INDEX "IngredientBatch_supplierId_idx" ON "IngredientBatch"("supplierId");
CREATE INDEX "IngredientBatch_purchaseOrderId_idx" ON "IngredientBatch"("purchaseOrderId");
CREATE INDEX "BatchUsage_batchId_createdAt_idx" ON "BatchUsage"("batchId", "createdAt");

-- AddForeignKey
ALTER TABLE "IngredientBatch" ADD CONSTRAINT "IngredientBatch_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "IngredientBatch" ADD CONSTRAINT "IngredientBatch_ingredientId_fkey" FOREIGN KEY ("ingredientId") REFERENCES "Ingredient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "IngredientBatch" ADD CONSTRAINT "IngredientBatch_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "IngredientBatch" ADD CONSTRAINT "IngredientBatch_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "PurchaseOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "IngredientBatch" ADD CONSTRAINT "IngredientBatch_purchaseOrderItemId_fkey" FOREIGN KEY ("purchaseOrderItemId") REFERENCES "PurchaseOrderItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "BatchUsage" ADD CONSTRAINT "BatchUsage_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "IngredientBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
