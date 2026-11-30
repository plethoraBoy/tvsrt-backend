# Build from the repository root:
# docker build -f services/orders/Dockerfile -t skyview-orders-service .
FROM rust:1.100-slim AS builder
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
COPY crates ./crates
COPY services ./services
RUN cargo build -p skyview-orders-service --release

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=builder /app/target/release/skyview-orders-service /usr/local/bin/orders
ENV PORT=8002
EXPOSE 8002
CMD ["orders"]
