-- SQLite migration: menu scheduling, branch pricing and image metadata.

-- AlterTable
ALTER TABLE "MenuCategory" ADD COLUMN "imageAlt" TEXT;
ALTER TABLE "MenuCategory" ADD COLUMN "imageCredit" TEXT;
ALTER TABLE "MenuItem" ADD COLUMN "imageAlt" TEXT;
ALTER TABLE "MenuItem" ADD COLUMN "imageCredit" TEXT;

-- CreateTable
CREATE TABLE "MenuAvailabilitySchedule" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "menuItemId" TEXT NOT NULL,
    "branchId" TEXT,
    "dayOfWeek" INTEGER NOT NULL,
    "startMinute" INTEGER NOT NULL,
    "endMinute" INTEGER NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "MenuAvailabilitySchedule_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "MenuItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MenuAvailabilitySchedule_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "BranchMenuPrice" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "branchId" TEXT NOT NULL,
    "menuItemId" TEXT NOT NULL,
    "price" DECIMAL NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "BranchMenuPrice_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BranchMenuPrice_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "MenuItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "MenuAvailabilitySchedule_menuItemId_dayOfWeek_idx" ON "MenuAvailabilitySchedule"("menuItemId", "dayOfWeek");
CREATE INDEX "MenuAvailabilitySchedule_branchId_idx" ON "MenuAvailabilitySchedule"("branchId");
CREATE UNIQUE INDEX "BranchMenuPrice_branchId_menuItemId_key" ON "BranchMenuPrice"("branchId", "menuItemId");
CREATE INDEX "BranchMenuPrice_menuItemId_idx" ON "BranchMenuPrice"("menuItemId");
