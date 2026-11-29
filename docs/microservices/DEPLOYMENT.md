# Microservices deployment (migration stage)

## Cost-efficient Render plan

Do not deploy 12 paid web services immediately. Stage the migration:

1. One Render web service for the gateway (`skyview-api-gateway`).
2. One Render web service for the legacy monolith (`skyview-all-api`) — unchanged.
3. One Render web service for the catalog service (`skyview-catalog-service`).
4. Group future services into a small number of Render web services only when the
   plan supports it; keep each as an independent binary and runtime process.

All services point at the same Supabase database during migration. Service-owned
schemas are introduced with additive migrations only.

## Gateway environment

- `PORT` (default 8000)
- `JWT_SECRET` (must match the legacy backend)
- `UPSTREAM_TIMEOUT_MS` (default 5000)
- `RATE_LIMIT_MAX` (default 1000)
- `LEGACY_BACKEND_URL` (legacy monolith base URL)
- `SERVICE_IDENTITY_URL`, `SERVICE_ORDERS_URL`, `SERVICE_CATALOG_URL`, ... one per service
  (defaults to `http://127.0.0.1:4010+` for local development)

## Catalog environment

- `PORT` (default 8003)
- `DATABASE_URL` (Supabase pooler session connection)

## Health checks

Gateway: `GET /health`, `GET /ready`.
Catalog: `GET /health`, `GET /ready` (ready verifies database connectivity).

## Build

```
cargo build --workspace --release
cargo build -p skyview-api-gateway --release
cargo build -p skyview-catalog-service --release
```

Dockerfiles build from the repository root as shown in each file.

## Rollback

Keep `LEGACY_BACKEND_URL` pointing at the existing monolith. Removing the gateway
and restoring the original Render service URL is sufficient to roll back client
traffic; no database rollback is required.
