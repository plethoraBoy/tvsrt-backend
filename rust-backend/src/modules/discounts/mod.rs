use axum::{extract::{State, Path, Json}, routing::{get, post, put, delete}, Json as AxumJson, Router};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Deserialize)]
struct CreateDiscount { name: String, value: String }

#[derive(Deserialize)]
struct UpdateDiscount { name: Option<String>, value: Option<String> }

#[derive(Serialize)]
struct DiscountDto { id: String, name: String, value: String }

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/", get(list).post(create))
        .route("/:id", put(update).delete(remove))
}

async fn list(State(state): State<Arc<AppState>>) -> Result<AxumJson<Vec<DiscountDto>>> {
    let rows = sqlx::query("SELECT id, name, value FROM \"Discount\" ORDER BY name ASC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| DiscountDto { id: r.get("id"), name: r.get("name"), value: r.get("value") }).collect();
    Ok(AxumJson(items))
}

async fn create(State(state): State<Arc<AppState>>, Json(req): Json<CreateDiscount>) -> Result<AxumJson<DiscountDto>> {
    let id = Uuid::new_v4().to_string();
    sqlx::query("INSERT INTO \"Discount\" (id, name, value, createdAt, updatedAt) VALUES ($1,$2,$3,NOW(),NOW())")
        .bind(&id).bind(&req.name).bind(&req.value).execute(&state.pool).await.map_err(AppError::Db)?;
    Ok(AxumJson(DiscountDto { id, name: req.name, value: req.value }))
}

async fn update(State(state): State<Arc<AppState>>, Path(id): Path<String>, Json(req): Json<UpdateDiscount>) -> Result<AxumJson<DiscountDto>> {
    sqlx::query("UPDATE \"Discount\" SET name = COALESCE($1, name), value = COALESCE($2, value), updatedAt = NOW() WHERE id = $3")
        .bind(&req.name).bind(&req.value).bind(&id).execute(&state.pool).await.map_err(AppError::Db)?;
    let row = sqlx::query("SELECT id, name, value FROM \"Discount\" WHERE id = $1").bind(&id).fetch_one(&state.pool).await.map_err(AppError::Db)?;
    Ok(AxumJson(DiscountDto { id: row.get("id"), name: row.get("name"), value: row.get("value") }))
}

async fn remove(State(state): State<Arc<AppState>>, Path(id): Path<String>) -> Result<StatusCode> {
    sqlx::query("DELETE FROM \"Discount\" WHERE id = $1").bind(&id).execute(&state.pool).await.map_err(AppError::Db)?;
    Ok(StatusCode::NO_CONTENT)
}