#![allow(dead_code)]

mod common;
mod config;
mod database;
mod errors;
mod middleware;
mod modules;

use axum::{
    extract::State,
    http::{header, HeaderValue},
    middleware::from_fn,
    routing::get,
    Json, Router,
};
use common::{diagnostics, AppState};
use middleware::{
    admin_write_guard, auditor_guard, auth_middleware, auth_rate_limit, rate_limit, request_log,
};
use modules::{
    audit_logs, auth, automation, branches, categories, customers, enterprise, floors, generic,
    integrations, inventory, invoices, kitchen, kitchen_stations, kot, loyalty, menu, modifiers,
    orders, page_access, payments, recipes, reports, reservations, roles, saas, settings,
    subscriptions,
    suppliers, tables, users, variants, waste, websocket,
};
use serde_json::json;
use std::net::SocketAddr;
use std::sync::Arc;
use tower_http::{cors::CorsLayer, set_header::SetResponseHeaderLayer};
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

async fn health(State(state): State<Arc<AppState>>) -> Json<serde_json::Value> {
    let db_ok = sqlx::query("SELECT 1").execute(&state.pool).await.is_ok();
    Json(json!({"status": if db_ok { "ok" } else { "degraded" }, "database": db_ok}))
}

#[tokio::main]
async fn main() {
    dotenvy::dotenv().ok();
    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()),
        )
        .with(tracing_subscriber::fmt::layer())
        .init();

    let cfg = config::Config::from_env();
    let pool = database::create_pool(&cfg.database_url).await;
    if std::env::var("AUTO_MIGRATE").as_deref() == Ok("true") {
        database::ensure_schema(&pool).await;
    }
    let state = Arc::new(AppState::new(
        pool,
        cfg.jwt_secret.clone(),
        cfg.jwt_refresh_secret.clone(),
    ));

    let public = Router::new()
        .route("/health", get(health))
        .nest("/api/auth", auth::router());

    let protected = Router::new()
        .route("/api/auth/me", get(auth::me))
        .nest(
            "/api/users",
            users::router().layer(from_fn(admin_write_guard)),
        )
        .nest(
            "/api/roles",
            roles::router().layer(from_fn(admin_write_guard)),
        )
        .nest(
            "/api/branches",
            branches::router().layer(from_fn(admin_write_guard)),
        )
        .nest("/api/menu", menu::router())
        .nest("/api/orders", orders::router())
        .nest("/api/payments", payments::router())
        .nest("/api/invoices", invoices::router())
        .nest("/api/inventory", inventory::router())
        .nest("/api/ingredients/inventory", inventory::router())
        .route(
            "/api/ingredients/reorder/alerts",
            get(reports::reorder_alerts),
        )
        .nest("/api/customers", customers::router())
        .nest("/api/reports", reports::router())
        .nest("/api/reservations", reservations::router())
        .nest("/api/recipes", recipes::router())
        .nest("/api/settings", settings::router())
        .nest("/api/loyalty", loyalty::router())
        .nest("/api/waste", waste::router())
        .nest("/api/kitchen/stations", kitchen_stations::router())
        .nest("/api/kitchen", kitchen::router())
        .nest("/api/floors", floors::router())
        .nest(
            "/api/audit",
            audit_logs::router().layer(from_fn(auditor_guard)),
        )
        .route(
            "/api/system/diagnostics",
            get(diagnostics::handler).layer(from_fn(auditor_guard)),
        )
        .nest("/api/integrations", integrations::router())
        .nest("/api/automation", automation::router())
        .nest("/api/enterprise", enterprise::router())
        .nest("/api/subscriptions", subscriptions::router())
        .nest("/api/plans", saas::plans_router())
        .nest("/api/tenants", saas::tenants_router())
        .nest("/api/page-access", page_access::router())
        .nest("/api/suppliers", suppliers::router())
        .nest("/api/categories", categories::router())
        .nest("/api/tables", tables::router())
        .nest("/api/modifiers", modifiers::router())
        .nest("/api/variants", variants::router())
        .nest("/api/kot", kot::router())
        .nest("/ws", websocket::router())
        .fallback(generic::handle)
        .layer(from_fn(auth_middleware));

    let origins: Vec<HeaderValue> = std::env::var("CORS_ORIGIN")
        .unwrap_or_else(|_| "http://localhost:3000".to_string())
        .split(',')
        .filter_map(|o| HeaderValue::from_str(o.trim()).ok())
        .collect();
    let allowed_headers = [
        header::AUTHORIZATION,
        header::CONTENT_TYPE,
        header::ACCEPT,
        header::ORIGIN,
        header::HeaderName::from_static("idempotency-key"),
    ];
    let cors = CorsLayer::new()
        .allow_origin(origins)
        .allow_methods([
            axum::http::Method::GET,
            axum::http::Method::POST,
            axum::http::Method::PUT,
            axum::http::Method::PATCH,
            axum::http::Method::DELETE,
            axum::http::Method::OPTIONS,
        ])
        .allow_headers(allowed_headers)
        .allow_credentials(true);

    let app = public
        .layer(from_fn(auth_rate_limit))
        .merge(protected.layer(from_fn(rate_limit)))
        .layer(from_fn(request_log))
        .layer(cors)
        .layer(SetResponseHeaderLayer::overriding(
            header::X_CONTENT_TYPE_OPTIONS,
            HeaderValue::from_static("nosniff"),
        ))
        .layer(SetResponseHeaderLayer::overriding(
            header::X_FRAME_OPTIONS,
            HeaderValue::from_static("DENY"),
        ))
        .layer(SetResponseHeaderLayer::overriding(
            header::STRICT_TRANSPORT_SECURITY,
            HeaderValue::from_static("max-age=31536000; includeSubDomains"),
        ))
        .layer(SetResponseHeaderLayer::overriding(
            header::CONTENT_SECURITY_POLICY,
            HeaderValue::from_static("default-src 'self'"),
        ))
        .with_state(state);

    let addr = SocketAddr::from(([0, 0, 0, 0], cfg.port));
    tracing::info!("listening on {}", addr);
    let listener = tokio::net::TcpListener::bind(addr).await.unwrap();
    axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>())
        .with_graceful_shutdown(shutdown_signal())
        .await
        .unwrap();
}

async fn shutdown_signal() {
    let _ = tokio::signal::ctrl_c().await;
    tracing::info!("shutting down gracefully");
}
