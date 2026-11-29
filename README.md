# TVSRT Backend (Rust/Axum)

Production backend built with Rust, Axum, Tokio and SQLx against PostgreSQL/Supabase.

## Run locally

```bash
cd rust-backend
DATABASE_URL=postgresql://... cargo run
```

Health: `GET /health`

To bootstrap a fresh local database, copy `.env.example` to `.env`, set a local
`DATABASE_URL`, and set `AUTO_MIGRATE=true` for the first run. That applies
`rust-backend/migrations/001_auth.sql` and seeds `admin@pos.com` / `password123`.
Leave `AUTO_MIGRATE=false` for any shared or production database.

Auth endpoints (same contract the POS web app uses):

- `POST /api/auth/login` — `{ identifier, password }` → `{ user, accessToken, refreshToken }`
- `POST /api/auth/refresh` — `{ refreshToken }` → rotated token pair
- `POST /api/auth/logout` — `{ refreshToken }` → revokes the refresh token
- `GET /api/auth/me` — `Authorization: Bearer <accessToken>` → `{ user }`

To point the POS web app at this backend locally, set `BACKEND_ORIGIN=http://127.0.0.1:4000`
in `tvsrt-restaurant-pos/apps/web/.env.local`; the web app proxies `/api/*` there.

## Build

```bash
cd rust-backend && cargo build --release
```

## Tests

```bash
cd rust-backend && cargo test
```

## Microservices migration workspace

The repository root is now a Cargo workspace. The legacy monolith in
`rust-backend/` is excluded from it and remains the compatibility backend.

```bash
# Build every gateway/service independently
cargo build --workspace --release
cargo build -p skyview-api-gateway --release
cargo build -p skyview-catalog-service --release

# Test the workspace
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
```

Run the gateway and the first extracted service:

```bash
DATABASE_URL=postgresql://... SERVICE_CATALOG_URL=http://127.0.0.1:4012 \
  LEGACY_BACKEND_URL=http://127.0.0.1:4000 JWT_SECRET=... PORT=5000 \
  cargo run -p skyview-api-gateway

DATABASE_URL=postgresql://... PORT=4012 cargo run -p skyview-catalog-service
```

Gateway routes `/api/v1/*` to services and forwards legacy `/api/*` to
`LEGACY_BACKEND_URL`. See `docs/microservices/` for architecture, service mapping,
deployment and rollback instructions.
