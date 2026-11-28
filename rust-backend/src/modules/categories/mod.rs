use axum::{extract::{State, Path, Json}, routing::{get, post, put, delete}, Json as AxumJson, Router};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Deserialize)]
struct CreateCategory { name: String, parent_id: Option<String> }

#[derive(Deserialize)]
struct UpdateCategory { name: Option<String>, parent_id: Option<String> }

#[derive(Serialize)]
struct CategoryDto { id: String, name: String, parent_id: Option<String> }

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/", get(list).post(create))
        .route("/:id", put(update).delete(remove))
}

async fn list(State(state): State<Arc<AppState>>) -> Result<AxumJson<Vec<CategoryDto>>> {
    let rows = sqlx::query("SELECT id, name, parentId FROM \"MenuCategory\" WHERE deletedAt IS NULL ORDER BY name ASC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| CategoryDto { id: r.get("id"), name: r.get("name"), parent_id: r.try_get("parentId").ok() }).collect();
    Ok(AxumJson(items))
}

async fn create(State(state): State<Arc<AppState>>, Json(req): Json<CreateCategory>) -> Result<AxumJson<CategoryDto>> {
    let id = Uuid::new_v4().to_string();
    sqlx::query("INSERT INTO \"MenuCategory\" (id, name, parentId, active, createdAt, updatedAt) VALUES ($1,$2,$3,true,NOW(),NOW())")
        .bind(&id).bind(&req.name).bind(&req.parent_id).execute(&state.pool).await.map_err(AppError::Db)?;
    Ok(AxumJson(CategoryDto { id, name: req.name, parent_id: req.parent_id }))
}

async fn update(State(state): State<Arc<AppState>>, Path(id): Path<String>, Json(req): Json<UpdateCategory>) -> Result<AxumJson<CategoryDto>> {
    sqlx::query("UPDATE \"MenuCategory\" SET name = COALESCE($1, name), parentId = COALESCE($2, parentId), updatedAt = NOW() WHERE id = $3")
        .bind(&req.name).bind(&req.parent_id).bind(&id).execute(&state.pool).await.map_err(AppError::Db)?;
    let row = sqlx::query("SELECT id, name, parentId FROM \"MenuCategory\" WHERE id = $1")
        .bind(&id).fetch_one(&state.pool).await.map_err(AppError::Db)?;
    Ok(AxumJson(CategoryDto { id: row.get("id"), name: row.get("name"), parent_id: row.try_get("parentId").ok() }))
}

async fn remove(State(state): State<Arc<AppState>>, Path(id): Path<String>) -> Result<StatusCode> {
    sqlx::query("UPDATE \"MenuCategory\" SET deletedAt = NOW() WHERE id = $1").bind(&id).execute(&state.pool).await.map_err(AppError::Db)?;
    Ok(StatusCode::NO_CONTENT)
}