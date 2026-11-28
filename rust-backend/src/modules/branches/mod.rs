use axum::{extract::State, routing::get, Json, Router};
use serde::Serialize;
use sqlx::Row;
use std::sync::Arc;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Serialize)]
struct BranchDto {
    id: String,
    name: String,
    code: Option<String>,
}

pub fn router() -> Router<Arc<AppState>> {
    Router::new().route("/", get(list))
}

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<BranchDto>>> {
    let rows = sqlx::query("SELECT id, name, code FROM \"Branch\" ORDER BY name ASC LIMIT 100")
        .fetch_all(&state.pool)
        .await
        .map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| BranchDto {
        id: r.get("id"),
        name: r.get("name"),
        code: r.try_get("code").ok(),
    }).collect();
    Ok(Json(items))
}