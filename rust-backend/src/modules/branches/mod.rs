use axum::{extract::{State, Path, Json}, routing::{get, put}, Json as AxumJson, Router};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Deserialize)]
struct CreateBranch { name: String, code: Option<String> }

#[derive(Deserialize)]
struct UpdateBranch { name: Option<String>, code: Option<String> }

#[derive(Serialize)]
struct BranchDto { id: String, name: String, code: Option<String> }

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/", get(list).post(create))
        .route("/:id", put(update).delete(remove))
}

async fn list(State(state): State<Arc<AppState>>) -> Result<AxumJson<Vec<BranchDto>>> {
    let rows = sqlx::query("SELECT id, name, code FROM \"Branch\" ORDER BY name ASC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| BranchDto { id: r.get("id"), name: r.get("name"), code: r.try_get("code").ok() }).collect();
    Ok(AxumJson(items))
}

async fn create(State(state): State<Arc<AppState>>, Json(req): Json<CreateBranch>) -> Result<AxumJson<BranchDto>> {
    let id = Uuid::new_v4().to_string();
    sqlx::query("INSERT INTO \"Branch\" (id, name, code, \"createdAt\", \"updatedAt\") VALUES ($1,$2,$3,NOW(),NOW())")
        .bind(&id).bind(&req.name).bind(&req.code).execute(&state.pool).await.map_err(AppError::Db)?;
    Ok(AxumJson(BranchDto { id, name: req.name, code: req.code }))
}

async fn update(State(state): State<Arc<AppState>>, Path(id): Path<String>, Json(req): Json<UpdateBranch>) -> Result<AxumJson<BranchDto>> {
    sqlx::query("UPDATE \"Branch\" SET name = COALESCE($1, name), code = COALESCE($2, code), \"updatedAt\" = NOW() WHERE id = $3")
        .bind(&req.name).bind(&req.code).bind(&id).execute(&state.pool).await.map_err(AppError::Db)?;
    let row = sqlx::query("SELECT id, name, code FROM \"Branch\" WHERE id = $1")
        .bind(&id).fetch_one(&state.pool).await.map_err(AppError::Db)?;
    Ok(AxumJson(BranchDto { id: row.get("id"), name: row.get("name"), code: row.try_get("code").ok() }))
}

async fn remove(State(state): State<Arc<AppState>>, Path(id): Path<String>) -> Result<StatusCode> {
    sqlx::query("UPDATE \"Branch\" SET \"deletedAt\" = NOW() WHERE id = $1").bind(&id).execute(&state.pool).await.map_err(AppError::Db)?;
    Ok(StatusCode::NO_CONTENT)
}