use axum::{extract::State, routing::get, Json, Router};
use serde::Serialize;
use sqlx::Row;
use std::sync::Arc;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Serialize)]
struct WasteDto { id: String, reason: String }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/", get(list)) }

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<WasteDto>>> {
    let rows = sqlx::query("SELECT id, reason FROM \"WasteRecord\" ORDER BY \"createdAt\" DESC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| WasteDto { id: r.get("id"), reason: r.get("reason") }).collect();
    Ok(Json(items))
}