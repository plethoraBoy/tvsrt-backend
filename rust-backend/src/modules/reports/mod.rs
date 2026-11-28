use axum::{extract::State, routing::get, Json, Router};
use serde::Serialize;
use sqlx::Row;
use std::sync::Arc;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Serialize)]
struct SummaryDto { total_orders: i64, total_revenue: f64 }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/summary", get(summary)) }

async fn summary(State(state): State<Arc<AppState>>) -> Result<Json<SummaryDto>> {
    let row = sqlx::query("SELECT COUNT(*)::bigint AS c, COALESCE(SUM(total::float8),0) AS r FROM \"Order\" WHERE deletedAt IS NULL")
        .fetch_one(&state.pool).await.map_err(AppError::Db)?;
    Ok(Json(SummaryDto { total_orders: row.get("c"), total_revenue: row.get("r") }))
}