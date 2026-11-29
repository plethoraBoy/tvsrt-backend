# Build from the repository root:
# docker build -f platform/gateway/Dockerfile -t skyview-api-gateway .
FROM rust:1.100-slim AS builder
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
COPY platform ./platform
RUN cargo build -p skyview-api-gateway --release

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=builder /app/target/release/skyview-api-gateway /usr/local/bin/gateway
ENV PORT=4000
EXPOSE 4000
CMD ["gateway"]
