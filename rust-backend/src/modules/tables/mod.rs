use axum::{extract::State, routing::{get, post}, Json, Router};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Deserialize)]
struct CreateTable { number: String }

#[derive(Serialize)]
struct TableDto { id: String, number: String, status: String }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/", get(list).post(create)) }

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<TableDto>>> {
    let rows = sqlx::query("SELECT id, number, status FROM \"DiningTable\" ORDER BY number ASC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| TableDto { id: r.get("id"), number: r.get("number"), status: r.get("status") }).collect();
    Ok(Json(items))
}

async fn create(State(state): State<Arc<AppState>>, Json(req): Json<CreateTable>) -> Result<Json<TableDto>> {
    let id = Uuid::new_v4().to_string();
    sqlx::query("INSERT INTO \"DiningTable\" (id, number, status, createdAt, updatedAt) VALUES ($1,$2,'AVAILABLE',NOW(),NOW())")
        .bind(&id).bind(&req.number).execute(&state.pool).await.map_err(AppError::Db)?;
    Ok(Json(TableDto { id, number: req.number, status: "AVAILABLE".to_string() }))
}