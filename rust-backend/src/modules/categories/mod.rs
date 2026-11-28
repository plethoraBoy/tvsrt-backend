use axum::{extract::State, routing::{get, post}, Json, Router};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Deserialize)]
struct CreateCategory { name: String, parent_id: Option<String> }

#[derive(Serialize)]
struct CategoryDto { id: String, name: String, parent_id: Option<String> }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/", get(list).post(create)) }

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<CategoryDto>>> {
    let rows = sqlx::query("SELECT id, name, parentId FROM \"MenuCategory\" WHERE deletedAt IS NULL ORDER BY name ASC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| CategoryDto { id: r.get("id"), name: r.get("name"), parent_id: r.try_get("parentId").ok() }).collect();
    Ok(Json(items))
}

async fn create(State(state): State<Arc<AppState>>, Json(req): Json<CreateCategory>) -> Result<Json<CategoryDto>> {
    let id = Uuid::new_v4().to_string();
    sqlx::query("INSERT INTO \"MenuCategory\" (id, name, parentId, active, createdAt, updatedAt) VALUES ($1,$2,$3,true,NOW(),NOW())")
        .bind(&id).bind(&req.name).bind(&req.parent_id)
        .execute(&state.pool).await.map_err(AppError::Db)?;
    Ok(Json(CategoryDto { id, name: req.name, parent_id: req.parent_id }))
}