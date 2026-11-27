-- Registered devices for floor-staff restaurant LAN enforcement.

CREATE TABLE "RegisteredDevice" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "label" TEXT,
    "role" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastSeenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RegisteredDevice_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RegisteredDevice_tenantId_deviceId_key" ON "RegisteredDevice"("tenantId", "deviceId");
CREATE INDEX "RegisteredDevice_tenantId_active_idx" ON "RegisteredDevice"("tenantId", "active");

ALTER TABLE "RegisteredDevice" ADD CONSTRAINT "RegisteredDevice_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
