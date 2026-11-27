# Archived database schemas (reference only)

The authoritative Prisma schema is `backend/prisma/schema.prisma` (SQLite provider, `Decimal` money).
It is the only schema used by generate, migrate, and test setup.

The schemas in this directory are archived references, not active configuration:

- `schema.prisma` — stale SQLite model set with older models and `Float` money fields.
- `schema.postgres.prisma` — PostgreSQL provider example; it diverges from the authoritative model
  set and is not wired into any script.

Operators: do **not** copy either file over `backend/prisma/schema.prisma` without a reviewed
migration and a verified backup. Changing the provider or model set this way is not a safe shortcut.
See `backend/prisma/README.md` and `documentation/INSTALLATION.md` for the supported workflow.
