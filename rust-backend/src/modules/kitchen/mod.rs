use axum::{extract::{State, Path, Json}, routing::{get, patch}, Json as AxumJson, Router};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::sync::Arc;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Deserialize)]
struct UpdateTicket { status: String }

#[derive(Serialize)]
struct TicketDto { id: String, station: String, status: String }

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/tickets", get(list))
        .route("/tickets/:id", patch(update))
}

async fn list(State(state): State<Arc<AppState>>) -> Result<AxumJson<Vec<TicketDto>>> {
    let rows = sqlx::query("SELECT id, station, status FROM \"KitchenTicket\" ORDER BY createdAt DESC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| TicketDto { id: r.get("id"), station: r.get("station"), status: r.get("status") }).collect();
    Ok(AxumJson(items))
}

async fn update(State(state): State<Arc<AppState>>, Path(id): Path<String>, Json(req): Json<UpdateTicket>) -> Result<AxumJson<TicketDto>> {
    sqlx::query("UPDATE \"KitchenTicket\" SET status = $1 WHERE id = $2")
        .bind(&req.status).bind(&id).execute(&state.pool).await.map_err(AppError::Db)?;
    let row = sqlx::query("SELECT id, station, status FROM \"KitchenTicket\" WHERE id = $1")
        .bind(&id).fetch_one(&state.pool).await.map_err(AppError::Db)?;
    let _ = state.tx.send(format!("ticket:updated:{}", id));
    Ok(AxumJson(TicketDto { id: row.get("id"), station: row.get("station"), status: row.get("status") }))
}