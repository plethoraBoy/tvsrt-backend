use axum::{extract::State, routing::get, Json, Router};
use serde::Serialize;
use sqlx::Row;
use std::sync::Arc;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Serialize)]
struct DraftDto { key: String, payload: serde_json::Value }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/", get(list)) }

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<DraftDto>>> {
    let rows = sqlx::query("SELECT key, payload FROM \"PosDraft\" ORDER BY updatedAt DESC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| DraftDto { key: r.get("key"), payload: r.get("payload") }).collect();
    Ok(Json(items))
}