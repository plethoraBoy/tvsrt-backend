use axum::{
    extract::{Path, State},
    http::StatusCode,
    routing::get,
    Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};
use skyview_common::ApiError;
use sqlx::{PgPool, Row};
use std::{net::SocketAddr, sync::Arc, time::Duration};
use uuid::Uuid;

#[derive(Clone)]
struct AppState {
    pool: PgPool,
}

#[derive(Deserialize)]
struct CreateCategory {
    name: String,
    #[serde(default)]
    name_ta: Option<String>,
    #[serde(default)]
    sort_order: i32,
}

fn pool() -> PgPool {
    let url = std::env::var("DATABASE_URL").expect("DATABASE_URL must be set for catalog service");
    sqlx::postgres::PgPoolOptions::new()
        .max_connections(3)
        .acquire_timeout(Duration::from_secs(30))
        .connect_lazy(&url)
        .expect("invalid DATABASE_URL")
}

async fn health() -> Json<Value> {
    Json(json!({ "status": "ok", "service": "catalog" }))
}

async fn ready(State(state): State<Arc<AppState>>) -> Result<Json<Value>, ApiError> {
    sqlx::query("SELECT 1")
        .execute(&state.pool)
        .await
        .map_err(|error| {
            tracing::error!(error = %error, "catalog database check failed");
            ApiError::Upstream("Database unavailable".to_string())
        })?;
    Ok(Json(json!({ "ready": true, "service": "catalog" })))
}

async fn list_categories(State(state): State<Arc<AppState>>) -> Result<Json<Vec<Value>>, ApiError> {
    let rows = sqlx::query(
        r#"SELECT json_build_object('id', id, 'name', name, 'nameTa', "nameTa", 'sortOrder', "sortOrder") AS value
           FROM "MenuCategory" WHERE "deletedAt" IS NULL ORDER BY "sortOrder", name"#,
    )
    .fetch_all(&state.pool)
    .await
    .map_err(|error| {
        tracing::error!(error = %error, "category list failed");
        ApiError::Internal
    })?;
    Ok(Json(rows.into_iter().map(|row| row.get("value")).collect()))
}

async fn create_category(
    State(state): State<Arc<AppState>>,
    Json(req): Json<CreateCategory>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    let name = req.name.trim();
    if name.is_empty() {
        return Err(ApiError::BadRequest(
            "Category name is required".to_string(),
        ));
    }
    let id = Uuid::new_v4().to_string();
    sqlx::query(
        r#"INSERT INTO "MenuCategory" (id, name, "nameTa", "sortOrder", "updatedAt")
           VALUES ($1,$2,$3,$4,NOW())"#,
    )
    .bind(&id)
    .bind(name)
    .bind(req.name_ta)
    .bind(req.sort_order)
    .execute(&state.pool)
    .await
    .map_err(|error| {
        tracing::error!(error = %error, "category create failed");
        ApiError::Internal
    })?;
    Ok((StatusCode::CREATED, Json(json!({ "id": id, "name": name }))))
}

async fn list_items(State(state): State<Arc<AppState>>) -> Result<Json<Vec<Value>>, ApiError> {
    let rows = sqlx::query(
        r#"SELECT json_build_object('id', id, 'categoryId', "categoryId", 'name', name, 'price', price::float8, 'available', available) AS value
           FROM "MenuItem" WHERE "deletedAt" IS NULL ORDER BY name LIMIT 200"#,
    )
    .fetch_all(&state.pool)
    .await
    .map_err(|error| {
        tracing::error!(error = %error, "menu item list failed");
        ApiError::Internal
    })?;
    Ok(Json(rows.into_iter().map(|row| row.get("value")).collect()))
}

async fn get_item(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    let row = sqlx::query(
        r#"SELECT json_build_object('id', id, 'name', name, 'price', price::float8, 'available', available) AS value
           FROM "MenuItem" WHERE id = $1 AND "deletedAt" IS NULL"#,
    )
    .bind(&id)
    .fetch_optional(&state.pool)
    .await
    .map_err(|error| {
        tracing::error!(error = %error, "menu item fetch failed");
        ApiError::Internal
    })?
    .ok_or(ApiError::NotFound)?;
    Ok(Json(row.get("value")))
}

async fn delete_item(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    let result = sqlx::query(r#"UPDATE "MenuItem" SET "deletedAt" = NOW() WHERE id = $1"#)
        .bind(&id)
        .execute(&state.pool)
        .await
        .map_err(|error| {
            tracing::error!(error = %error, "menu item delete failed");
            ApiError::Internal
        })?;
    if result.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    Ok(StatusCode::NO_CONTENT)
}

fn app(state: Arc<AppState>) -> Router {
    Router::new()
        .route("/health", get(health))
        .route("/ready", get(ready))
        .route(
            "/api/v1/categories",
            get(list_categories).post(create_category),
        )
        .route("/api/v1/menu-items", get(list_items))
        .route("/api/v1/menu-items/:id", get(get_item).delete(delete_item))
        .with_state(state)
}

#[tokio::main]
async fn main() {
    skyview_observability::init("catalog-service");
    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(8003);
    let state = Arc::new(AppState { pool: pool() });
    let listener = tokio::net::TcpListener::bind(SocketAddr::from(([0, 0, 0, 0], port)))
        .await
        .expect("failed to bind catalog service");
    tracing::info!(port, "catalog service listening");
    axum::serve(listener, app(state))
        .with_graceful_shutdown(shutdown())
        .await
        .expect("catalog service failed");
}

async fn shutdown() {
    let _ = tokio::signal::ctrl_c().await;
}
