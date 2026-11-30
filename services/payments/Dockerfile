# Build from the repository root:
# docker build -f services/payments/Dockerfile -t skyview-payments-service .
FROM rust:1.100-slim AS builder
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
COPY crates ./crates
COPY services ./services
RUN cargo build -p skyview-payments-service --release

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=builder /app/target/release/skyview-payments-service /usr/local/bin/payments
ENV PORT=8005
EXPOSE 8005
CMD ["payments"]
