-- PostgreSQL equivalent of migration.sql. Apply manually to a PostgreSQL
-- database created from database/schema.postgres.prisma.

-- AlterTable
ALTER TABLE "MenuCategory" ADD COLUMN "imageAlt" TEXT;
ALTER TABLE "MenuCategory" ADD COLUMN "imageCredit" TEXT;
ALTER TABLE "MenuItem" ADD COLUMN "imageAlt" TEXT;
ALTER TABLE "MenuItem" ADD COLUMN "imageCredit" TEXT;

-- CreateTable
CREATE TABLE "MenuAvailabilitySchedule" (
    "id" TEXT NOT NULL,
    "menuItemId" TEXT NOT NULL,
    "branchId" TEXT,
    "dayOfWeek" INTEGER NOT NULL,
    "startMinute" INTEGER NOT NULL,
    "endMinute" INTEGER NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "MenuAvailabilitySchedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BranchMenuPrice" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "menuItemId" TEXT NOT NULL,
    "price" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "BranchMenuPrice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MenuAvailabilitySchedule_menuItemId_dayOfWeek_idx" ON "MenuAvailabilitySchedule"("menuItemId", "dayOfWeek");
CREATE INDEX "MenuAvailabilitySchedule_branchId_idx" ON "MenuAvailabilitySchedule"("branchId");
CREATE UNIQUE INDEX "BranchMenuPrice_branchId_menuItemId_key" ON "BranchMenuPrice"("branchId", "menuItemId");
CREATE INDEX "BranchMenuPrice_menuItemId_idx" ON "BranchMenuPrice"("menuItemId");

-- AddForeignKey
ALTER TABLE "MenuAvailabilitySchedule" ADD CONSTRAINT "MenuAvailabilitySchedule_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "MenuItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MenuAvailabilitySchedule" ADD CONSTRAINT "MenuAvailabilitySchedule_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BranchMenuPrice" ADD CONSTRAINT "BranchMenuPrice_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BranchMenuPrice" ADD CONSTRAINT "BranchMenuPrice_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "MenuItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
