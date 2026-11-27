# Prisma schema (authoritative)

`schema.prisma` in this directory is the **authoritative** schema used by Prisma generate, migrate,
and backend test setup. It declares the `sqlite` provider and uses `Decimal` for money fields.

The copies under `database/` are archived references only:

- `database/schema.prisma` — stale SQLite model set (older models, `Float` money).
- `database/schema.postgres.prisma` — PostgreSQL provider example that diverges from this schema.

Do **not** copy either archived file over this schema without a reviewed migration and a verified
backup. Replacing it changes the active provider and/or model set and can put existing data at risk.
See `database/README.md` and `documentation/INSTALLATION.md` for the supported workflow.
