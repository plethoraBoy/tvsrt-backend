-- Mobile POS support: optional PIN login and client-generated order ids.
ALTER TABLE "User" ADD COLUMN "pinHash" TEXT;

ALTER TABLE "Order" ADD COLUMN "clientId" TEXT;
CREATE UNIQUE INDEX "Order_clientId_key" ON "Order"("clientId");

-- Drop the legacy duplicates first: existing databases may have more than one
-- TaxConfig row, and a NOT NULL column cannot be added conditionally in plain SQL.
DELETE FROM "TaxConfig" WHERE "id" NOT IN (
  SELECT "id" FROM "TaxConfig" ORDER BY "createdAt" DESC, "id" LIMIT 1
);
ALTER TABLE "TaxConfig" ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
