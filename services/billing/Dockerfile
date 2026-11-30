# Build from the repository root:
# docker build -f services/billing/Dockerfile -t skyview-billing-service .
FROM rust:1.100-slim AS builder
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
COPY crates ./crates
COPY services ./services
RUN cargo build -p skyview-billing-service --release

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=builder /app/target/release/skyview-billing-service /usr/local/bin/billing
ENV PORT=8006
EXPOSE 8006
CMD ["billing"]
