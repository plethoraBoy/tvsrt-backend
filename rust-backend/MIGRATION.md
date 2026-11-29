# Rust Axum Migration Status

## Completed
- Cargo project scaffold, Axum HTTP server, `/health`, tracing, dotenv, PORT config
- SQLx/Postgres pool and full identity + restaurant schema (migrations under `migrations/`)
- Auth: login, refresh rotation, logout revocation, `/me`, bcrypt, JWT access/refresh split
- Core modules (users, roles, branches, menu, orders, payments, inventory) and a
  validated fallback CRUD layer for the remaining REST endpoints
- WebSockets, idempotency, CORS, rate limits, security headers

## Manual production SQL (not embedded in `ensure_schema`)

- `migrations/005_additive_schema.sql` — creates the 12 migration-defined tables
  missing from the live Supabase database, with `CREATE TABLE IF NOT EXISTS`, and
  seeds the default `LoyaltyConfig` row.
- `migrations/006_seed_business_data.sql` — additive demo rows for empty POS
  tables. Every insert uses `ON CONFLICT DO NOTHING`; branch/user IDs are resolved
  from existing rows. Auth/session tables and `AuditLog` are deliberately skipped.

- `migrations/007_revoke_rls_auto_enable.sql` — revokes public EXECUTE on the
  `SECURITY DEFINER` function flagged by Supabase's security advisor.

Apply these manually in the Supabase SQL editor, in order. They are not applied
at server startup and contain no DROP / DELETE / TRUNCATE of existing records.

**Execution status (2026-11-30):** 005, 006 and 007 were applied to the live
Supabase project via the Supabase migration tool (versions `20261129194641`,
`20261129194740`, and the RLS revoke). Verified row counts after seeding:
MenuCategory 2, MenuItem 3, Ingredient 2, Inventory 2, Customer 2, DiningTable 5,
Order 1, OrderItem 2, Payment 1, Invoice 1, KitchenTicket 1, TaxConfig 1,
OrderSplit 1, LoyaltyConfig 1. The deployed Render backend still needs a
redeploy before endpoints added after the last deploy become available.

## Notes
- This repository is Rust-only: there is no Node/NestJS backend to keep in sync.
- Run with `AUTO_MIGRATE=true` only against a local/dev database; it applies the
  schema and seeds `admin@pos.com` / `password123`.
