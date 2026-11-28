use axum::{extract::State, routing::{get, post}, Json, Router};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Deserialize)]
struct CreateBranch { name: String, code: Option<String> }

#[derive(Serialize)]
struct BranchDto { id: String, name: String, code: Option<String> }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/", get(list).post(create)) }

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<BranchDto>>> {
    let rows = sqlx::query("SELECT id, name, code FROM \"Branch\" ORDER BY name ASC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| BranchDto { id: r.get("id"), name: r.get("name"), code: r.try_get("code").ok() }).collect();
    Ok(Json(items))
}

async fn create(State(state): State<Arc<AppState>>, Json(req): Json<CreateBranch>) -> Result<Json<BranchDto>> {
    let id = Uuid::new_v4().to_string();
    sqlx::query("INSERT INTO \"Branch\" (id, name, code, createdAt, updatedAt) VALUES ($1,$2,$3,NOW(),NOW())")
        .bind(&id).bind(&req.name).bind(&req.code)
        .execute(&state.pool).await.map_err(AppError::Db)?;
    Ok(Json(BranchDto { id, name: req.name, code: req.code }))
}