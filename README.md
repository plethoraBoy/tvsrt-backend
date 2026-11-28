# TVSRT Backend (Rust/Axum)

Production backend built with Rust, Axum, Tokio and SQLx against PostgreSQL/Supabase.

## Run locally

```bash
cd rust-backend
DATABASE_URL=postgresql://... cargo run
```

Health: `GET /health`

## Build

```bash
cd rust-backend && cargo build --release
```

## Tests

```bash
cd rust-backend && cargo test
```
