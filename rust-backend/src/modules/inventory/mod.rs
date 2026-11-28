use axum::{extract::State, routing::get, Json, Router};
use serde::Serialize;
use sqlx::Row;
use std::sync::Arc;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Serialize)]
struct InventoryDto { ingredient_id: String, quantity: f64 }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/", get(list)) }

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<InventoryDto>>> {
    let rows = sqlx::query("SELECT ingredientId, quantity FROM \"Inventory\" ORDER BY ingredientId ASC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| InventoryDto {
        ingredient_id: r.get("ingredientId"),
        quantity: r.get::<f64, _>("quantity"),
    }).collect();
    Ok(Json(items))
}