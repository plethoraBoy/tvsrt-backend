# Phase 3 audit — current state (2026-11-30)

## Repository state
- Branch `engineering/phase0-audit` in both repos, pushed.
- Backend HEAD `eb4f374`; frontend HEAD `b1b99c8`.
- Working trees clean.

## Workspace
Root `Cargo.toml` workspace excludes `rust-backend/` (monolith stays intact).
Members: `platform/crates/{common,config,contracts,auth,observability}`,
`platform/gateway`, `platform/services/catalog`.

## Gateway
- Port 8000 (`API_GATEWAY_PORT` or `PORT`).
- JWT verification on protected v1 routes; public auth paths exempt.
- Request IDs, CORS, rate limit, upstream timeout, security headers,
  structured failure logs, graceful shutdown.
- `EXTRACTED_SERVICES` (default `catalog`): extracted routes go to their own
  binary; all other `/api/v1/*` requests are rewritten to `/api/*` and sent to
  `LEGACY_BACKEND_URL` (monolith :4000).
- Unknown v1 routes return 404; unauthenticated protected routes return 401.

## Ports
Gateway 8000; identity 8001, orders 8002, catalog 8003, kitchen 8004,
payments 8005, billing 8006, inventory 8007, restaurant 8008, customers 8009,
reporting 8010, notifications 8011, platform 8012. Monolith 4000.

## Frontend
Single Axios client in `apps/web/src/lib/api.ts` uses
`NEXT_PUBLIC_API_BASE_URL ?? "/api"`; local env points to
`http://localhost:8000/api/v1`. No component calls a microservice port directly.
Typecheck and production build PASS. Socket.IO still connects to same-origin Next
(not yet proxied by the gateway) — known gap.

## Database
Supabase PostgreSQL 17.12, `public` schema. 58+ tables, RLS enabled on all
tables (no policies; backend uses `postgres` role with BYPASSRLS). Migrations
005 (additive schema), 006 (seed), 007 (RLS function revoke) applied via MCP and
recorded in Supabase migration history. Actual role IDs: `role_superadmin_001`,
`1000`, `role_cashier_001` — differ from seed IDs.

## Tests/tools available
- Rust: cargo check/test/clippy/build all PASS (4 workspace unit tests; 16 monolith tests).
- Web: bun typecheck/build PASS, 91 files / 433 tests PASS.
- Supabase CLI absent; Docker present; JDK absent; Playwright available in POS repo.
- Live verified: gateway health/ready, catalog GET/POST, legacy orders/auth/me/branches,
  JWT enforcement, 404 unknown route.

## Extraction status
Only Catalog extracted. Identity, Orders, Kitchen, Payments, Billing, Inventory,
Restaurant, Customers, Reporting, Notifications and Platform still run in the monolith.

## Blockers
Supabase local stack (CLI), Android (JDK), printer/WhatsApp hardware, Render deploy,
browser E2E of all pages not yet run.
