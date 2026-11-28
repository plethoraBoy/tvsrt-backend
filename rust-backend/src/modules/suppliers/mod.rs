use axum::{extract::{State, Path, Json}, routing::{get, post, put, delete}, Json as AxumJson, Router};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Deserialize)]
struct CreateSupplier { name: String }

#[derive(Deserialize)]
struct UpdateSupplier { name: Option<String> }

#[derive(Serialize)]
struct SupplierDto { id: String, name: String }

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/", get(list).post(create))
        .route("/:id", put(update).delete(remove))
}

async fn list(State(state): State<Arc<AppState>>) -> Result<AxumJson<Vec<SupplierDto>>> {
    let rows = sqlx::query("SELECT id, name FROM \"Supplier\" ORDER BY name ASC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| SupplierDto { id: r.get("id"), name: r.get("name") }).collect();
    Ok(AxumJson(items))
}

async fn create(State(state): State<Arc<AppState>>, Json(req): Json<CreateSupplier>) -> Result<AxumJson<SupplierDto>> {
    let id = Uuid::new_v4().to_string();
    sqlx::query("INSERT INTO \"Supplier\" (id, name, createdAt, updatedAt) VALUES ($1,$2,NOW(),NOW())")
        .bind(&id).bind(&req.name).execute(&state.pool).await.map_err(AppError::Db)?;
    Ok(AxumJson(SupplierDto { id, name: req.name }))
}

async fn update(State(state): State<Arc<AppState>>, Path(id): Path<String>, Json(req): Json<UpdateSupplier>) -> Result<AxumJson<SupplierDto>> {
    sqlx::query("UPDATE \"Supplier\" SET name = COALESCE($1, name), updatedAt = NOW() WHERE id = $2")
        .bind(&req.name).bind(&id).execute(&state.pool).await.map_err(AppError::Db)?;
    let row = sqlx::query("SELECT id, name FROM \"Supplier\" WHERE id = $1").bind(&id).fetch_one(&state.pool).await.map_err(AppError::Db)?;
    Ok(AxumJson(SupplierDto { id: row.get("id"), name: row.get("name") }))
}

async fn remove(State(state): State<Arc<AppState>>, Path(id): Path<String>) -> Result<StatusCode> {
    sqlx::query("DELETE FROM \"Supplier\" WHERE id = $1").bind(&id).execute(&state.pool).await.map_err(AppError::Db)?;
    Ok(StatusCode::NO_CONTENT)
}