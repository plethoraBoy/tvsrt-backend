use axum::{extract::{State, Path}, routing::{get, delete}, Json, Router};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::sync::Arc;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Deserialize)]
struct UpsertDraft { key: String, payload: serde_json::Value }

#[derive(Serialize)]
struct DraftDto { key: String, payload: serde_json::Value }

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/", get(list).put(upsert))
        .route("/:key", delete(remove))
}

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<DraftDto>>> {
    let rows = sqlx::query("SELECT key, payload FROM \"PosDraft\" ORDER BY \"updatedAt\" DESC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| DraftDto { key: r.get("key"), payload: r.get("payload") }).collect();
    Ok(Json(items))
}

async fn upsert(State(state): State<Arc<AppState>>, Json(req): Json<UpsertDraft>) -> Result<Json<DraftDto>> {
    sqlx::query("INSERT INTO \"PosDraft\" (key, payload, \"createdAt\", \"updatedAt\") VALUES ($1,$2,NOW(),NOW()) ON CONFLICT (key) DO UPDATE SET payload = EXCLUDED.payload, \"updatedAt\" = NOW()")
        .bind(&req.key).bind(&req.payload).execute(&state.pool).await.map_err(AppError::Db)?;
    Ok(Json(DraftDto { key: req.key, payload: req.payload }))
}

async fn remove(State(state): State<Arc<AppState>>, Path(key): Path<String>) -> Result<StatusCode> {
    sqlx::query("DELETE FROM \"PosDraft\" WHERE key = $1").bind(&key).execute(&state.pool).await.map_err(AppError::Db)?;
    Ok(StatusCode::NO_CONTENT)
}