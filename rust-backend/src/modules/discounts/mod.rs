use axum::{extract::State, routing::{get, post}, Json, Router};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Deserialize)]
struct CreateDiscount { name: String, value: String }

#[derive(Serialize)]
struct DiscountDto { id: String, name: String, value: String }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/", get(list).post(create)) }

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<DiscountDto>>> {
    let rows = sqlx::query("SELECT id, name, value FROM \"Discount\" ORDER BY name ASC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| DiscountDto { id: r.get("id"), name: r.get("name"), value: r.get("value") }).collect();
    Ok(Json(items))
}

async fn create(State(state): State<Arc<AppState>>, Json(req): Json<CreateDiscount>) -> Result<Json<DiscountDto>> {
    let id = Uuid::new_v4().to_string();
    sqlx::query("INSERT INTO \"Discount\" (id, name, value, createdAt, updatedAt) VALUES ($1,$2,$3,NOW(),NOW())")
        .bind(&id).bind(&req.name).bind(&req.value).execute(&state.pool).await.map_err(AppError::Db)?;
    Ok(Json(DiscountDto { id, name: req.name, value: req.value }))
}