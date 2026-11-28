use axum::{extract::{State, Path, Json}, routing::{get, post, put, delete}, Json as AxumJson, Router};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Deserialize)]
struct CreateTable { number: String }

#[derive(Deserialize)]
struct UpdateTable { number: Option<String>, status: Option<String> }

#[derive(Serialize)]
struct TableDto { id: String, number: String, status: String }

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/", get(list).post(create))
        .route("/:id", put(update).delete(remove))
}

async fn list(State(state): State<Arc<AppState>>) -> Result<AxumJson<Vec<TableDto>>> {
    let rows = sqlx::query("SELECT id, number, status FROM \"DiningTable\" ORDER BY number ASC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| TableDto { id: r.get("id"), number: r.get("number"), status: r.get("status") }).collect();
    Ok(AxumJson(items))
}

async fn create(State(state): State<Arc<AppState>>, Json(req): Json<CreateTable>) -> Result<AxumJson<TableDto>> {
    let id = Uuid::new_v4().to_string();
    sqlx::query("INSERT INTO \"DiningTable\" (id, number, status, createdAt, updatedAt) VALUES ($1,$2,'AVAILABLE',NOW(),NOW())")
        .bind(&id).bind(&req.number).execute(&state.pool).await.map_err(AppError::Db)?;
    Ok(AxumJson(TableDto { id, number: req.number, status: "AVAILABLE".to_string() }))
}

async fn update(State(state): State<Arc<AppState>>, Path(id): Path<String>, Json(req): Json<UpdateTable>) -> Result<AxumJson<TableDto>> {
    sqlx::query("UPDATE \"DiningTable\" SET number = COALESCE($1, number), status = COALESCE($2, status), updatedAt = NOW() WHERE id = $3")
        .bind(&req.number).bind(&req.status).bind(&id).execute(&state.pool).await.map_err(AppError::Db)?;
    let row = sqlx::query("SELECT id, number, status FROM \"DiningTable\" WHERE id = $1").bind(&id).fetch_one(&state.pool).await.map_err(AppError::Db)?;
    Ok(AxumJson(TableDto { id: row.get("id"), number: row.get("number"), status: row.get("status") }))
}

async fn remove(State(state): State<Arc<AppState>>, Path(id): Path<String>) -> Result<StatusCode> {
    sqlx::query("DELETE FROM \"DiningTable\" WHERE id = $1").bind(&id).execute(&state.pool).await.map_err(AppError::Db)?;
    Ok(StatusCode::NO_CONTENT)
}