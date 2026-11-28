mod common;
mod config;
mod database;
mod errors;
mod middleware;
mod modules;

use axum::{extract::State, middleware::from_fn, routing::get, Json, Router};
use serde_json::json;
use common::AppState;
use middleware::auth_middleware;
use modules::{
    audit_logs, auth, automation, billing, branches, categories, customers, discounts, enterprise,
    floors, integrations, inventory, kitchen, kitchen_stations, kot, loyalty, menu, modifiers,
    notifications, orders, page_access, payments, pos_drafts, products, recipes, reports,
    reservations, roles, settings, subscriptions, suppliers, tables, taxes, users, variants, waste,
    websocket,
};
use std::net::SocketAddr;
use sqlx::Executor;
use std::sync::Arc;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

async fn health(State(state): State<Arc<AppState>>) -> Json<serde_json::Value> {
    let db_ok = sqlx::query("SELECT 1").execute(&state.pool).await.is_ok();
    Json(json!({"status": if db_ok { "ok" } else { "degraded" }, "database": db_ok}))
}

#[tokio::main]
async fn main() {
    dotenvy::dotenv().ok();
    tracing_subscriber::registry()
        .with(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()))
        .with(tracing_subscriber::fmt::layer())
        .init();

    let cfg = config::Config::from_env();
    let pool = database::create_pool(&cfg.database_url).await;
    let state = Arc::new(AppState::new(pool, cfg.jwt_secret.clone()));

    let public = Router::new()
        .route("/health", get(health))
        .nest("/api/auth", auth::router());

    let protected = Router::new()
        .nest("/api/users", users::router())
        .nest("/api/roles", roles::router())
        .nest("/api/branches", branches::router())
        .nest("/api/menu", menu::router())
        .nest("/api/orders", orders::router())
        .nest("/api/payments", payments::router())
        .nest("/api/inventory", inventory::router())
        .nest("/api/customers", customers::router())
        .nest("/api/reports", reports::router())
        .nest("/api/reservations", reservations::router())
        .nest("/api/recipes", recipes::router())
        .nest("/api/settings", settings::router())
        .nest("/api/loyalty", loyalty::router())
        .nest("/api/waste", waste::router())
        .nest("/api/pos-drafts", pos_drafts::router())
        .nest("/api/kitchen/stations", kitchen_stations::router())
        .nest("/api/kitchen", kitchen::router())
        .nest("/api/floors", floors::router())
        .nest("/api/audit", audit_logs::router())
        .nest("/api/integrations", integrations::router())
        .nest("/api/automation", automation::router())
        .nest("/api/enterprise", enterprise::router())
        .nest("/api/subscriptions", subscriptions::router())
        .nest("/api/page-access", page_access::router())
        .nest("/api/suppliers", suppliers::router())
        .nest("/api/categories", categories::router())
        .nest("/api/products", products::router())
        .nest("/api/tables", tables::router())
        .nest("/api/taxes", taxes::router())
        .nest("/api/discounts", discounts::router())
        .nest("/api/modifiers", modifiers::router())
        .nest("/api/variants", variants::router())
        .nest("/api/kot", kot::router())
        .nest("/api/billing", billing::router())
        .nest("/api/automation", automation::router())
        .nest("/ws", websocket::router())
        .layer(from_fn(auth_middleware));

    let app = public.merge(protected).with_state(state);

    let addr = SocketAddr::from(([0, 0, 0, 0], cfg.port));
    tracing::info!("listening on {}", addr);
    let listener = tokio::net::TcpListener::bind(addr).await.unwrap();
    axum::serve(listener, app).await.unwrap();
}
