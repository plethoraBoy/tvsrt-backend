# Phase 7 — Index review

## Schema/index changes made

**None.** No Prisma schema, migration, or `db push` was performed for this phase.
`backend/prisma/schema.prisma` and `backend/prisma/migrations/**` are unchanged by Phase 7.
All new pagination/filter queries reuse the indexes that already exist in the schema:

- `MenuItem`: `@@index([categoryId])`, `@@index([available])`, `@@index([station])`
- `MenuCategory`: `@@index([parentId])`, `@@index([active])`
- `Order`: `@@index([branchId, createdAt])`, `@@index([status])`, `@@index([customerId])`, `@@index([tableId])`, plus the unique index on `orderNumber`

`page`/`pageSize` are implemented with `skip`/`take` on the existing `createdAt`/`name` sorted queries; no new database object is required for correctness.

## Recommendation only (not implemented)

If list endpoints become a measurable hot path, consider these composite indexes in a **future, separately reviewed migration**. They are recommendations only — do not apply them as part of Phase 7.

| Model | Suggested composite index | Supports |
| --- | --- | --- |
| `MenuItem` | `@@index([deletedAt, categoryId, name])` | Deleted-row filter + category filter + name sort/search used by `GET /api/menu-items` |
| `Order` | `@@index([deletedAt, branchId, status, type, createdAt])` | Deleted-row filter + branch scope + status/type filters + `createdAt desc` ordering used by `GET /api/orders` |

Notes for the future migration:

- For `MenuItem`, the leading `deletedAt` column matches the universal soft-delete predicate; the trailing `name` column avoids an extra sort. If search becomes case-insensitive, evaluate a trigram index separately.
- For `Order`, the existing `@@index([branchId, createdAt])` already covers the common branch-only list. The wider composite is only justified when status/type filters are consistently supplied together; otherwise prefer keeping the narrower index and adding `@@index([deletedAt, status, createdAt])`.
- `orderNumber` remains covered by its existing unique index for exact-match filtering.
