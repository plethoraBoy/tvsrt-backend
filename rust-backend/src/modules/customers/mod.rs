use axum::{extract::{State, Path, Json}, routing::{get, post, put}, Json as AxumJson, Router};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Deserialize)]
struct CreateCustomer { name: String, phone: Option<String> }

#[derive(Deserialize)]
struct UpdateCustomer { name: Option<String>, phone: Option<String> }

#[derive(Serialize)]
struct CustomerDto { id: String, name: String, phone: Option<String> }

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/", get(list).post(create))
        .route("/:id", put(update))
}

async fn list(State(state): State<Arc<AppState>>) -> Result<AxumJson<Vec<CustomerDto>>> {
    let rows = sqlx::query("SELECT id, name, phone FROM \"Customer\" WHERE deletedAt IS NULL ORDER BY name ASC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| CustomerDto { id: r.get("id"), name: r.get("name"), phone: r.try_get("phone").ok() }).collect();
    Ok(AxumJson(items))
}

async fn create(State(state): State<Arc<AppState>>, Json(req): Json<CreateCustomer>) -> Result<AxumJson<CustomerDto>> {
    let id = Uuid::new_v4().to_string();
    sqlx::query("INSERT INTO \"Customer\" (id, name, phone, createdAt, updatedAt) VALUES ($1,$2,$3,NOW(),NOW())")
        .bind(&id).bind(&req.name).bind(&req.phone).execute(&state.pool).await.map_err(AppError::Db)?;
    Ok(AxumJson(CustomerDto { id, name: req.name, phone: req.phone }))
}

async fn update(State(state): State<Arc<AppState>>, Path(id): Path<String>, Json(req): Json<UpdateCustomer>) -> Result<AxumJson<CustomerDto>> {
    sqlx::query("UPDATE \"Customer\" SET name = COALESCE($1, name), phone = COALESCE($2, phone), updatedAt = NOW() WHERE id = $3")
        .bind(&req.name).bind(&req.phone).bind(&id).execute(&state.pool).await.map_err(AppError::Db)?;
    let row = sqlx::query("SELECT id, name, phone FROM \"Customer\" WHERE id = $1")
        .bind(&id).fetch_one(&state.pool).await.map_err(AppError::Db)?;
    Ok(AxumJson(CustomerDto { id: row.get("id"), name: row.get("name"), phone: row.try_get("phone").ok() }))
}