-- CreateTable
CREATE TABLE "EnterpriseRecord" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "branchId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "payload" JSONB NOT NULL,
    "createdById" TEXT,
    "updatedById" TEXT,
    "deletedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "EnterpriseRecord_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "EnterpriseRecord_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "EnterpriseRecord_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "EnterpriseRecord_key_branchId_idx" ON "EnterpriseRecord"("key", "branchId");

-- CreateIndex
CREATE INDEX "EnterpriseRecord_key_status_idx" ON "EnterpriseRecord"("key", "status");

-- CreateIndex
CREATE INDEX "EnterpriseRecord_branchId_deletedAt_idx" ON "EnterpriseRecord"("branchId", "deletedAt");
