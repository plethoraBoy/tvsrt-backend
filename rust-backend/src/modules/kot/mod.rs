use axum::{extract::State, routing::get, Json, Router};
use serde::Serialize;
use sqlx::Row;
use std::sync::Arc;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Serialize)]
struct KotDto { id: String, station: String, status: String }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/", get(list)) }

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<KotDto>>> {
    let rows = sqlx::query("SELECT id, station, status FROM \"KitchenTicket\" ORDER BY \"createdAt\" DESC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| KotDto { id: r.get("id"), station: r.get("station"), status: r.get("status") }).collect();
    Ok(Json(items))
}