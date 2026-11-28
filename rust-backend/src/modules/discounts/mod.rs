use axum::{extract::State, routing::get, Json, Router};
use serde::Serialize;
use sqlx::Row;
use std::sync::Arc;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Serialize)]
struct DiscountDto { id: String, name: String, value: String }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/", get(list)) }

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<DiscountDto>>> {
    let rows = sqlx::query("SELECT id, name, value FROM \"Discount\" ORDER BY name ASC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| DiscountDto { id: r.get("id"), name: r.get("name"), value: r.get("value") }).collect();
    Ok(Json(items))
}