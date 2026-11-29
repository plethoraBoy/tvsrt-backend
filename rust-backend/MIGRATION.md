# Rust Axum Migration Status

## Completed
- Cargo project scaffold, Axum HTTP server, `/health`, tracing, dotenv, PORT config
- SQLx/Postgres pool and full identity + restaurant schema (migrations under `migrations/`)
- Auth: login, refresh rotation, logout revocation, `/me`, bcrypt, JWT access/refresh split
- Core modules (users, roles, branches, menu, orders, payments, inventory) and a
  validated fallback CRUD layer for the remaining REST endpoints
- WebSockets, idempotency, CORS, rate limits, security headers

## Notes
- This repository is Rust-only: there is no Node/NestJS backend to keep in sync.
- Run with `AUTO_MIGRATE=true` only against a local/dev database; it applies the
  schema and seeds `admin@pos.com` / `password123`.
