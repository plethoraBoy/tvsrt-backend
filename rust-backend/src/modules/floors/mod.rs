use axum::{extract::State, routing::{get, post}, Json, Router};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Deserialize)]
struct CreateFloor { name: String }

#[derive(Serialize)]
struct FloorDto { id: String, name: String }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/", get(list).post(create)) }

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<FloorDto>>> {
    let rows = sqlx::query("SELECT id, name FROM \"Floor\" ORDER BY name ASC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| FloorDto { id: r.get("id"), name: r.get("name") }).collect();
    Ok(Json(items))
}

async fn create(State(state): State<Arc<AppState>>, Json(req): Json<CreateFloor>) -> Result<Json<FloorDto>> {
    let id = Uuid::new_v4().to_string();
    sqlx::query("INSERT INTO \"Floor\" (id, name, createdAt, updatedAt) VALUES ($1,$2,NOW(),NOW())")
        .bind(&id).bind(&req.name).execute(&state.pool).await.map_err(AppError::Db)?;
    Ok(Json(FloorDto { id, name: req.name }))
}