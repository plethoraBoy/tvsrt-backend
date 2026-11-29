# Target microservices architecture

## Current state (preserved)

`rust-backend/` remains the working monolith and compatibility layer. It keeps all
existing routes, business logic, migrations and frontend contracts. It is excluded
from the new workspace so existing `cargo` commands and the Dockerfile continue to work.

## New workspace (independently buildable)

```
tvsrt-backend/
  Cargo.toml                # workspace root; excludes rust-backend
  platform/
    crates/
      common/               # ApiError + structured error responses
      config/               # env-driven gateway/service configuration
      contracts/            # v1 route registry, no business logic
      auth/                 # JWT verification, shared contract
      observability/        # tracing initialization
    gateway/                # skyview-api-gateway binary
    services/
      catalog/              # skyview-catalog-service binary (real SQLx DB access)
```

## Gateway responsibilities

- Single public entry point (`/api/v1/*`).
- JWT verification for protected v1 routes; forwards trusted `x-user-*` headers.
- Legacy `/api/*` routes are forwarded to `LEGACY_BACKEND_URL` (Strangler Fig).
- Route registry resolves prefixes to service names; no CRUD logic in the gateway.
- Request IDs, CORS, security headers, in-memory rate limit, upstream timeout,
  structured failure logs, health/readiness, graceful shutdown.

## Service boundaries

| Service | Owns (modules) |
|---|---|
| identity | auth, users, roles, permissions, page_access |
| orders | orders, pos_drafts |
| catalog | products, categories, menu, variants, modifiers, recipes |
| kitchen | kitchen, kitchen_stations, kot, kitchen websocket |
| payments | payments |
| billing | billing, invoices, taxes |
| inventory | inventory, suppliers, waste, purchase orders |
| restaurant | restaurants, branches, floors, tables, reservations, settings |
| customers | customers, loyalty, discounts |
| reporting | reports, dashboard analytics |
| notifications | notifications, integrations |
| platform | saas, subscriptions, enterprise, automation, audit_logs |

## Migration approach

1. Phase 1/2 (this change): audit + workspace, shared crates, gateway, first service.
2. Phase 3: extract Identity, Catalog, Orders behind v1 routes; keep legacy fallback.
3. Phase 4/5: extract remaining services.
4. Phase 6/7: cut clients over to v1, then production hardening.

Events: transactional outbox in the owning service, idempotent consumers. No broker
is introduced until throughput justifies it.

## Deployment

Each crate builds its own binary. Grouping several services into one Render web
service is acceptable during migration, but binaries and runtime boundaries stay
separate. `SERVICE_<NAME>_URL` env vars point the gateway at each service.
