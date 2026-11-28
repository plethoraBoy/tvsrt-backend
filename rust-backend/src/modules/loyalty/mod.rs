use axum::{extract::State, routing::get, Json, Router};
use serde::Serialize;
use sqlx::Row;
use std::sync::Arc;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Serialize)]
struct LoyaltyDto { id: String, points: i32 }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/config", get(config)) }

async fn config(State(state): State<Arc<AppState>>) -> Result<Json<Vec<LoyaltyDto>>> {
    let rows = sqlx::query("SELECT id, points FROM \"LoyaltyTransaction\" ORDER BY createdAt DESC LIMIT 10")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| LoyaltyDto { id: r.get("id"), points: r.get("points") }).collect();
    Ok(Json(items))
}