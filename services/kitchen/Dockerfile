# Build from the repository root:
# docker build -f services/kitchen/Dockerfile -t skyview-kitchen-service .
FROM rust:1.100-slim AS builder
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
COPY crates ./crates
COPY services ./services
RUN cargo build -p skyview-kitchen-service --release

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=builder /app/target/release/skyview-kitchen-service /usr/local/bin/kitchen
ENV PORT=8004
EXPOSE 8004
CMD ["kitchen"]
