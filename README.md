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
