use axum::{extract::State, routing::{get, post}, Json, Router};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Deserialize)]
struct CreateTax { name: String, rate: String }

#[derive(Serialize)]
struct TaxDto { id: String, name: String, rate: String }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/", get(list).post(create)) }

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<TaxDto>>> {
    let rows = sqlx::query("SELECT id, name, rate FROM \"TaxConfig\" ORDER BY name ASC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| TaxDto { id: r.get("id"), name: r.get("name"), rate: r.get("rate") }).collect();
    Ok(Json(items))
}

async fn create(State(state): State<Arc<AppState>>, Json(req): Json<CreateTax>) -> Result<Json<TaxDto>> {
    let id = Uuid::new_v4().to_string();
    sqlx::query("INSERT INTO \"TaxConfig\" (id, name, rate, createdAt, updatedAt) VALUES ($1,$2,$3,NOW(),NOW())")
        .bind(&id).bind(&req.name).bind(&req.rate).execute(&state.pool).await.map_err(AppError::Db)?;
    Ok(Json(TaxDto { id, name: req.name, rate: req.rate }))
}