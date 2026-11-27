-- PostgreSQL migration: page-level access grants.
-- Extends the existing Role/Permission model; no parallel authorization system.

CREATE TABLE "PageAccessGrant" (
    "id" TEXT NOT NULL,
    "pageKey" TEXT NOT NULL,
    "permissionKey" TEXT NOT NULL,
    "subjectType" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "effect" TEXT NOT NULL,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PageAccessGrant_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PageAccessGrant_pageKey_permissionKey_subjectType_subjectId_key"
    ON "PageAccessGrant"("pageKey", "permissionKey", "subjectType", "subjectId");

CREATE INDEX "PageAccessGrant_subjectType_subjectId_idx"
    ON "PageAccessGrant"("subjectType", "subjectId");

CREATE INDEX "PageAccessGrant_pageKey_idx" ON "PageAccessGrant"("pageKey");

ALTER TABLE "PageAccessGrant" ADD CONSTRAINT "PageAccessGrant_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PageAccessGrant" ADD CONSTRAINT "PageAccessGrant_updatedById_fkey"
    FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
