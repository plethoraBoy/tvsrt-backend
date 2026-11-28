use axum::{extract::State, routing::get, Json, Router};
use serde::Serialize;
use sqlx::Row;
use std::sync::Arc;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Serialize)]
struct PaymentDto { id: String, order_id: String, method: String, amount: String, status: String }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/", get(list)) }

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<PaymentDto>>> {
    let rows = sqlx::query("SELECT id, orderId, method, amount, status FROM \"Payment\" ORDER BY createdAt DESC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| PaymentDto {
        id: r.get("id"),
        order_id: r.get("orderId"),
        method: r.get("method"),
        amount: r.get("amount"),
        status: r.get("status"),
    }).collect();
    Ok(Json(items))
}