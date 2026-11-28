use axum::{extract::State, routing::get, Json, Router};
use serde::Serialize;
use sqlx::Row;
use std::sync::Arc;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Serialize)]
struct OrderDto { id: String, order_number: String, status: String, total: String }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/", get(list)) }

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<OrderDto>>> {
    let rows = sqlx::query("SELECT id, orderNumber, status, total FROM \"Order\" WHERE deletedAt IS NULL ORDER BY createdAt DESC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| OrderDto {
        id: r.get("id"),
        order_number: r.get("orderNumber"),
        status: r.get("status"),
        total: r.get("total"),
    }).collect();
    Ok(Json(items))
}