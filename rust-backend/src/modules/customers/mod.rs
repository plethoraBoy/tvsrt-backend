use axum::{extract::State, routing::get, Json, Router};
use serde::Serialize;
use sqlx::Row;
use std::sync::Arc;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Serialize)]
struct CustomerDto { id: String, name: String, phone: Option<String> }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/", get(list)) }

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<CustomerDto>>> {
    let rows = sqlx::query("SELECT id, name, phone FROM \"Customer\" WHERE deletedAt IS NULL ORDER BY name ASC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| CustomerDto {
        id: r.get("id"), name: r.get("name"), phone: r.try_get("phone").ok(),
    }).collect();
    Ok(Json(items))
}