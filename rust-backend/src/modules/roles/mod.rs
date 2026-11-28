use axum::{extract::State, routing::get, Json, Router};
use serde::Serialize;
use sqlx::Row;
use std::sync::Arc;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Serialize)]
struct RoleDto { id: String, name: String }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/", get(list)) }

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<RoleDto>>> {
    let rows = sqlx::query("SELECT id, name FROM \"Role\" ORDER BY name ASC")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| RoleDto { id: r.get("id"), name: r.get("name") }).collect();
    Ok(Json(items))
}