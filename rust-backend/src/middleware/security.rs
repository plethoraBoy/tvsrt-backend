use axum::{extract::Request, http::StatusCode, middleware::Next, response::{IntoResponse, Response}};
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

static WINDOW: Duration = Duration::from_secs(15 * 60);

#[derive(Default)]
struct Counts {
    hits: HashMap<String, (usize, Instant)>,
}

static COUNTS: LazyLock<Mutex<Counts>> = LazyLock::new(|| Mutex::new(Counts { hits: HashMap::new() }));

fn client_ip(req: &Request) -> String {
    req.headers()
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("unknown")
        .to_string()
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
    if !check(format!("auth:{}", client_ip(&req)), 10) {
        return StatusCode::TOO_MANY_REQUESTS.into_response();
    }
    next.run(req).await
}