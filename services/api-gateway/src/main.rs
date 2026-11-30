use axum::{
    body::Body,
    extract::{ConnectInfo, Request, State},
    http::{header, HeaderMap, HeaderName, HeaderValue, Uri},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use serde_json::json;
use skyview_auth::verify_access;
use skyview_common::ApiError;
use skyview_config::Config;
use skyview_contracts::{resolve_service, API_PREFIX};
use std::{
    collections::HashMap,
    net::SocketAddr,
    sync::{Arc, Mutex},
    time::Duration,
};
use tower_http::cors::CorsLayer;
use uuid::Uuid;

#[derive(Clone)]
struct AppState {
    config: Arc<Config>,
    client: reqwest::Client,
    rate_counts: Arc<Mutex<HashMap<String, (usize, std::time::Instant)>>>,
}

#[derive(Clone)]
struct RequestId(String);

/// The web client and older clients call `/api/<module>`; the services expose
/// `/api/v1/<module>`. Normalise once at the gateway so both reach the same
/// handlers and the same authorization checks.
fn canonical_path(path: &str) -> String {
    match path.strip_prefix("/api/") {
        Some(rest) if rest != "v1" && !rest.starts_with("v1/") => format!("/api/v1/{rest}"),
        _ => path.to_string(),
    }
}

fn public_path(path: &str) -> bool {
    if path == "/health" || path == "/ready" {
        return true;
    }
    if !path.starts_with(API_PREFIX) {
        return true;
    }
    let auth_public = [
        "/api/v1/auth/login",
        "/api/v1/auth/refresh",
        "/api/v1/auth/password-reset/request",
        "/api/v1/auth/password-reset/confirm",
    ];
    auth_public
        .iter()
        .any(|candidate| path.starts_with(candidate))
}

async fn gateway_middleware(
    State(state): State<AppState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    mut req: Request,
    next: Next,
) -> Result<Response, ApiError> {
    let path = canonical_path(req.uri().path());
    let request_id = req
        .headers()
        .get("x-request-id")
        .and_then(|value| value.to_str().ok())
        .map(str::to_string)
        .unwrap_or_else(|| Uuid::new_v4().to_string());
    req.headers_mut()
        .insert("x-request-id", HeaderValue::from_str(&request_id).unwrap());
    req.extensions_mut().insert(RequestId(request_id.clone()));

    let key = req
        .headers()
        .get("x-forwarded-for")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(',').next())
        .map(str::trim)
        .map(str::to_string)
        .unwrap_or_else(|| peer.ip().to_string());
    {
        let mut counts = state.rate_counts.lock().unwrap();
        let now = std::time::Instant::now();
        let entry = counts.entry(key).or_insert((0, now));
        if now.duration_since(entry.1) > Duration::from_secs(900) {
            *entry = (0, now);
        }
        entry.0 += 1;
        if entry.0 > state.config.rate_limit_max {
            return Err(ApiError::BadRequest("Rate limit exceeded".to_string()));
        }
    }

    if !public_path(&path) {
        let token = req
            .headers()
            .get(header::AUTHORIZATION)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.strip_prefix("Bearer "))
            .ok_or(ApiError::Unauthorized)?;
        let claims =
            verify_access(token, &state.config.jwt_secret).map_err(|_| ApiError::Unauthorized)?;
        req.headers_mut().insert(
            "x-user-id",
            HeaderValue::from_str(&claims.claims.sub).unwrap(),
        );
        req.headers_mut().insert(
            "x-user-role-id",
            HeaderValue::from_str(&claims.claims.role_id).unwrap(),
        );
        req.headers_mut().insert(
            "x-user-role",
            HeaderValue::from_str(&claims.claims.role).unwrap(),
        );
        req.extensions_mut().insert(claims.claims);
    }

    let method = req.method().clone();
    let response = next.run(req).await;
    if !response.status().is_success() {
        tracing::warn!(method = %method, path = %path, status = response.status().as_u16(), request_id = %request_id, "gateway request failed");
    }
    Ok(response)
}

async fn health() -> Json<serde_json::Value> {
    Json(json!({ "status": "ok", "service": "api-gateway" }))
}

async fn ready(State(state): State<AppState>) -> Json<serde_json::Value> {
    let configured = state.config.service_urls.len();
    Json(json!({ "ready": true, "services": configured }))
}

fn strip_hop_headers(headers: &mut HeaderMap) {
    for name in [
        header::HOST,
        header::CONTENT_LENGTH,
        header::CONNECTION,
        HeaderName::from_static("x-user-id"),
        HeaderName::from_static("x-user-role"),
        HeaderName::from_static("x-user-role-id"),
    ] {
        headers.remove(name);
    }
}

async fn proxy(State(state): State<AppState>, req: Request) -> Result<Response, ApiError> {
    let method = req.method().clone();
    let uri: Uri = req.uri().clone();
    let path = canonical_path(uri.path());
    let query = uri.query().map(str::to_string).unwrap_or_default();

    if !path.starts_with(API_PREFIX) {
        return Err(ApiError::NotFound);
    }
    let service = resolve_service(&path).ok_or(ApiError::NotFound)?;
    let base = state
        .config
        .service_url(service)
        .ok_or_else(|| ApiError::Upstream(format!("No URL for service {service}")))?
        .to_string();
    let target = format!(
        "{base}{path}{}",
        if query.is_empty() {
            String::new()
        } else {
            format!("?{query}")
        }
    );

    let mut headers = req.headers().clone();
    if let Some(request_id) = req.extensions().get::<RequestId>() {
        headers.insert(
            "x-request-id",
            HeaderValue::from_str(&request_id.0)
                .unwrap_or_else(|_| HeaderValue::from_static("unknown")),
        );
    }
    strip_hop_headers(&mut headers);
    let body = axum::body::to_bytes(req.into_body(), 10 * 1024 * 1024)
        .await
        .map_err(|_| ApiError::BadRequest("Invalid request body".to_string()))?;

    let mut upstream = state.client.request(method, &target).headers(headers);
    if !body.is_empty() {
        upstream = upstream.body(body);
    }
    let response = upstream.send().await.map_err(|error| {
        tracing::error!(path = %path, error = %error, "upstream request failed");
        ApiError::Upstream("Upstream service unavailable".to_string())
    })?;
    let status = response.status();
    let content_type = response
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("application/json")
        .to_string();
    let bytes = response
        .bytes()
        .await
        .map_err(|_| ApiError::Upstream("Upstream body failed".to_string()))?;
    Ok((
        status,
        [(
            header::CONTENT_TYPE,
            HeaderValue::from_str(&content_type)
                .unwrap_or_else(|_| HeaderValue::from_static("application/octet-stream")),
        )],
        Body::from(bytes),
    )
        .into_response())
}

fn app(state: AppState) -> Router {
    Router::new()
        .route("/health", get(health))
        .route("/ready", get(ready))
        .fallback(proxy)
        .layer(middleware::from_fn_with_state(
            state.clone(),
            gateway_middleware,
        ))
        .layer(CorsLayer::permissive())
        .with_state(state)
}

#[tokio::main]
async fn main() {
    skyview_observability::init("api-gateway");
    let config = Config::from_env();
    let port = config.port;
    let client = reqwest::Client::builder()
        .timeout(Duration::from_millis(config.request_timeout_ms))
        .build()
        .expect("failed to build HTTP client");
    let state = AppState {
        config: Arc::new(config),
        client,
        rate_counts: Arc::new(Mutex::new(HashMap::new())),
    };
    let listener = tokio::net::TcpListener::bind(SocketAddr::from(([0, 0, 0, 0], port)))
        .await
        .expect("failed to bind");
    tracing::info!(port, "api gateway listening");
    axum::serve(
        listener,
        app(state).into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(shutdown())
    .await
    .expect("gateway failed");
}

async fn shutdown() {
    let _ = tokio::signal::ctrl_c().await;
    tracing::info!("gateway shutting down");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn public_routes_are_exempt_from_jwt() {
        assert!(public_path("/health"));
        assert!(public_path("/api/v1/auth/login"));
        assert!(!public_path("/api/v1/orders"));
    }

    #[test]
    fn legacy_api_paths_are_normalised_and_protected() {
        assert_eq!(canonical_path("/api/roles/1000"), "/api/v1/roles/1000");
        assert_eq!(canonical_path("/api/v1/roles"), "/api/v1/roles");
        assert_eq!(canonical_path("/health"), "/health");
        assert!(!public_path(&canonical_path("/api/roles/1000")));
        assert!(public_path(&canonical_path("/health")));
    }
}
