use axum::{extract::State, routing::get, Json, Router};
use serde::Serialize;
use sqlx::Row;
use std::sync::Arc;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Serialize)]
struct AuditDto { id: String, action: String, entity: String }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/", get(list)) }

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<AuditDto>>> {
    let rows = sqlx::query("SELECT id, action, entity FROM \"AuditLog\" ORDER BY createdAt DESC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| AuditDto { id: r.get("id"), action: r.get("action"), entity: r.get("entity") }).collect();
    Ok(Json(items))
}