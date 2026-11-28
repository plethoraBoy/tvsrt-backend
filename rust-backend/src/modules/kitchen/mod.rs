use axum::{extract::State, routing::get, Json, Router};
use serde::Serialize;
use sqlx::Row;
use std::sync::Arc;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Serialize)]
struct TicketDto { id: String, station: String, status: String }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/tickets", get(list)) }

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<TicketDto>>> {
    let rows = sqlx::query("SELECT id, station, status FROM \"KitchenTicket\" ORDER BY createdAt DESC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| TicketDto { id: r.get("id"), station: r.get("station"), status: r.get("status") }).collect();
    Ok(Json(items))
}