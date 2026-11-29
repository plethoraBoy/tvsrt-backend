use axum::{extract::State, routing::get, Json, Router};
use serde::Serialize;
use sqlx::Row;
use std::sync::Arc;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Serialize)]
struct InvoiceDto { id: String, order_id: String, total: String }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/", get(list)) }

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<InvoiceDto>>> {
    let rows = sqlx::query("SELECT id, \"orderId\", total FROM \"Invoice\" ORDER BY \"createdAt\" DESC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| InvoiceDto { id: r.get("id"), order_id: r.get("orderId"), total: r.get("total") }).collect();
    Ok(Json(items))
}