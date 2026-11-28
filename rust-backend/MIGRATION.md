# Rust Axum Migration Status

## Completed
- Cargo project scaffold
- Axum HTTP server + `/health`
- Tracing, dotenv, PORT config
- MSVC toolchain + build verified

## Next Phases
- Config module (env validation)
- Database pool (SQLx) + migrations
- Auth (JWT, Argon2/bcrypt)
- Core modules (users, roles, branches, menu, orders, payments, inventory)
- WebSockets (Axum ws)
- Idempotency + offline sync
- Tests + Docker

## Notes
- NestJS backend remains primary until Rust parity is verified.
- No production traffic should be switched until tests pass.