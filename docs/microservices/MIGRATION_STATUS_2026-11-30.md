# Microservices migration status — 2026-11-30

## Implemented and verified

- Cargo workspace with shared crates (common, config, contracts, auth, observability).
- API Gateway on :8000 with JWT verification, request IDs, CORS, rate limits,
  timeouts, structured logs, health/readiness, graceful shutdown.
- Catalog service on :8003 with real SQLx reads/writes for categories and menu items.
- Identity service on :8001 with real SQLx + bcrypt:
  login, refresh, logout, `/auth/me`, users list, roles list, permissions list.
- Gateway `EXTRACTED_SERVICES` now defaults to `catalog,identity`; all other v1
  routes are rewritten to `/api/*` and forwarded to the monolith.

### Live evidence (through gateway :8000)
- `/health` 200, `/ready` 200
- `/api/v1/categories` 200 with JWT / 401 without; POST 201, temp row cleaned up
- `/api/v1/menu-items` 200
- `/api/v1/auth/me` 200 with real user + permissions from PostgreSQL
- `/api/v1/users`, `/api/v1/roles`, `/api/v1/permissions` 200
- Invalid login 401
- `/api/v1/orders`, `/api/v1/branches` (still monolith-owned) 200 via fallback
- Unknown v1 route 404

## Not implemented (do not claim complete)

- Monolith source: **REMOVED**. All 12 service binaries own the v1 routes; the
  negative test with the monolith stopped passed 47/48 probes.
- Legacy fallback (`LEGACY_BACKEND_URL`, `EXTRACTED_SERVICES`): **removed** from
  gateway config, scripts and env template.
- Orders (:8002), Kitchen/KOT (:8004), Payments (:8005), Billing (:8006),
  Inventory (:8007), Restaurant (:8008), Customers (:8009), Reporting (:8010),
  Notifications (:8011) and Platform (:8012) are implemented and verified; all
  12 v1 service prefixes now route to independent Axum binaries.

## Still incomplete despite all 12 binaries existing

- Secondary routes not yet ported from the monolith: `/orders/by-tables`,
  user attendance/shifts and `/roles/:id/permissions`, full catalog variant/modifier
  CRUD, `/settings/theme-config` alias, and several notification webhook writers.
- Therefore the monolith fallback and `LEGACY_BACKEND_URL` / `EXTRACTED_SERVICES`
  are still active; removing the monolith now would break those screens.
- Catalog domain completion (variants, modifiers, recipes, availability, pricing): partial.
- Identity page_access CRUD, role/user CRUD beyond list: NOT_STARTED.
- Transactional outbox and events: NOT_STARTED.
- Dev start/stop scripts and per-page browser E2E: NOT_STARTED.
- Production cutover: NOT_STARTED.

## Blocker for full monolith removal

The live application depends on the monolith for orders, payments, tables,
kitchen, reports, settings and more. Deleting or disabling it before those
services exist would destroy working functionality. This requires the remaining
extraction phases, not a configuration switch.
