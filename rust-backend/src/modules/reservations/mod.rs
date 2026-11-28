use axum::{extract::State, routing::get, Json, Router};
use serde::Serialize;
use sqlx::Row;
use std::sync::Arc;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Serialize)]
struct ReservationDto { id: String, customer_name: Option<String>, status: String }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/", get(list)) }

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<ReservationDto>>> {
    let rows = sqlx::query("SELECT id, customerName, status FROM \"Reservation\" ORDER BY createdAt DESC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| ReservationDto {
        id: r.get("id"),
        customer_name: r.try_get("customerName").ok(),
        status: r.get("status"),
    }).collect();
    Ok(Json(items))
}