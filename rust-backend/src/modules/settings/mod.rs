use axum::{extract::State, routing::get, Json, Router};
use serde::Serialize;
use sqlx::Row;
use std::sync::Arc;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Serialize)]
struct SettingDto { key: String, value: String }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/", get(list)) }

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<SettingDto>>> {
    let rows = sqlx::query("SELECT key, value FROM \"Setting\" ORDER BY key ASC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| SettingDto { key: r.get("key"), value: r.get("value") }).collect();
    Ok(Json(items))
}