# Build from the repository root:
# docker build -f services/catalog/Dockerfile -t skyview-catalog-service .
FROM rust:1.100-slim AS builder
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
COPY crates ./crates
COPY services ./services
RUN cargo build -p skyview-catalog-service --release

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=builder /app/target/release/skyview-catalog-service /usr/local/bin/catalog
ENV PORT=8003
EXPOSE 8003
CMD ["catalog"]
