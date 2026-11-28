use axum::{extract::State, routing::get, Json, Router};
use serde::Serialize;
use sqlx::Row;
use std::sync::Arc;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Serialize)]
struct TableDto { id: String, number: String, status: String }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/", get(list)) }

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<TableDto>>> {
    let rows = sqlx::query("SELECT id, number, status FROM \"DiningTable\" ORDER BY number ASC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| TableDto { id: r.get("id"), number: r.get("number"), status: r.get("status") }).collect();
    Ok(Json(items))
}