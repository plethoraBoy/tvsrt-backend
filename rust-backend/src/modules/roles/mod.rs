use axum::{extract::State, routing::{get, post}, Json, Router};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Deserialize)]
struct CreateRole { name: String }

#[derive(Serialize)]
struct RoleDto { id: String, name: String }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/", get(list).post(create)) }

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<RoleDto>>> {
    let rows = sqlx::query("SELECT id, name FROM \"Role\" ORDER BY name ASC")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| RoleDto { id: r.get("id"), name: r.get("name") }).collect();
    Ok(Json(items))
}

async fn create(State(state): State<Arc<AppState>>, Json(req): Json<CreateRole>) -> Result<Json<RoleDto>> {
    let id = Uuid::new_v4().to_string();
    sqlx::query("INSERT INTO \"Role\" (id, name, createdAt, updatedAt) VALUES ($1,$2,NOW(),NOW())")
        .bind(&id).bind(&req.name).execute(&state.pool).await.map_err(AppError::Db)?;
    Ok(Json(RoleDto { id, name: req.name }))
}