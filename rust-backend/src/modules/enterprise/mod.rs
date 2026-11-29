use axum::{extract::State, routing::get, Json, Router};
use serde::Serialize;
use sqlx::Row;
use std::sync::Arc;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Serialize)]
struct EnterpriseDto { id: String, key: String }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/status", get(status)).route("/records", get(list)) }

async fn status() -> Json<serde_json::Value> { Json(serde_json::json!({"status":"ok"})) }

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<EnterpriseDto>>> {
    let rows = sqlx::query("SELECT id, key FROM \"EnterpriseRecord\" ORDER BY \"createdAt\" DESC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| EnterpriseDto { id: r.get("id"), key: r.get("key") }).collect();
    Ok(Json(items))
}