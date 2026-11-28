use axum::{extract::State, routing::get, Json, Router};
use serde::Serialize;
use sqlx::Row;
use std::sync::Arc;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Serialize)]
struct ReportDto { id: String, kind: String }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/", get(list)) }

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<ReportDto>>> {
    let rows = sqlx::query("SELECT id, 'summary' AS kind FROM \"Order\" WHERE deletedAt IS NULL ORDER BY createdAt DESC LIMIT 10")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| ReportDto { id: r.get("id"), kind: r.get("kind") }).collect();
    Ok(Json(items))
}