# Build from the repository root:
# docker build -f services/inventory/Dockerfile -t skyview-inventory-service .
FROM rust:1.100-slim AS builder
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
COPY crates ./crates
COPY services ./services
RUN cargo build -p skyview-inventory-service --release

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=builder /app/target/release/skyview-inventory-service /usr/local/bin/inventory
ENV PORT=8007
EXPOSE 8007
CMD ["inventory"]
