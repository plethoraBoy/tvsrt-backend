use axum::{extract::State, routing::get, Json, Router};
use serde::Serialize;
use sqlx::Row;
use std::sync::Arc;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Serialize)]
struct TenantDto { id: String, name: String }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/tenants", get(list)) }

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<TenantDto>>> {
    let rows = sqlx::query("SELECT id, name FROM \"Tenant\" ORDER BY name ASC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| TenantDto { id: r.get("id"), name: r.get("name") }).collect();
    Ok(Json(items))
}