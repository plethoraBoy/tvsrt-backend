use axum::{extract::{ConnectInfo, Request}, http::StatusCode, middleware::Next, response::{IntoResponse, Response}};
use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

static WINDOW: Duration = Duration::from_secs(15 * 60);

#[derive(Default)]
struct Counts {
    hits: HashMap<String, (usize, Instant)>,
}

static COUNTS: LazyLock<Mutex<Counts>> = LazyLock::new(|| Mutex::new(Counts { hits: HashMap::new() }));

fn client_ip(req: &Request) -> String {
    if let Some(forwarded) = req
        .headers()
        .get("x-forwarded-for")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(',').next())
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        return forwarded.to_string();
    }
    req.extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .map(|info| info.0.ip().to_string())
        .unwrap_or_else(|| "unknown".to_string())
}

fn check(key: String, max: usize) -> bool {
    let now = Instant::now();
    let mut counts = COUNTS.lock().unwrap();
    let entry = counts.hits.entry(key).or_insert((0, now));
    if now.duration_since(entry.1) > WINDOW {
        *entry = (0, now);
    }
    entry.0 += 1;
    entry.0 <= max
}

pub async fn rate_limit(req: Request, next: Next) -> Response {
    let max: usize = std::env::var("RATE_LIMIT_MAX").ok().and_then(|v| v.parse().ok()).unwrap_or(1000);
    if !check(client_ip(&req), max) {
        return StatusCode::TOO_MANY_REQUESTS.into_response();
    }
    next.run(req).await
}

pub async fn auth_rate_limit(req: Request, next: Next) -> Response {
    if req.uri().path() == "/health" {
        return next.run(req).await;
    }
    if !check(format!("auth:{}", client_ip(&req)), 10) {
        return StatusCode::TOO_MANY_REQUESTS.into_response();
    }
    next.run(req).await
}

/// Structured failure log: method, path and status only. No headers, tokens or
/// database details are ever written to the log.
pub async fn request_log(req: Request, next: Next) -> Response {
    let method = req.method().clone();
    let path = req.uri().path().to_string();
    let response = next.run(req).await;
    let status = response.status();
    if !status.is_success() {
        tracing::warn!(
            method = %method,
            path = %path,
            status = status.as_u16(),
            "api request failed"
        );
    }
    response
}