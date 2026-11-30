# Build from the repository root:
# docker build -f services/identity/Dockerfile -t skyview-identity-service .
FROM rust:1.100-slim AS builder
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
COPY crates ./crates
COPY services ./services
RUN cargo build -p skyview-identity-service --release

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=builder /app/target/release/skyview-identity-service /usr/local/bin/identity
ENV PORT=8001
EXPOSE 8001
CMD ["identity"]
