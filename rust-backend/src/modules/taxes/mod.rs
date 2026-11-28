use axum::{extract::{State, Path, Json}, routing::{get, post, put, delete}, Json as AxumJson, Router};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Deserialize)]
struct CreateTax { name: String, rate: String }

#[derive(Deserialize)]
struct UpdateTax { name: Option<String>, rate: Option<String> }

#[derive(Serialize)]
struct TaxDto { id: String, name: String, rate: String }

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/", get(list).post(create))
        .route("/:id", put(update).delete(remove))
}

async fn list(State(state): State<Arc<AppState>>) -> Result<AxumJson<Vec<TaxDto>>> {
    let rows = sqlx::query("SELECT id, name, rate FROM \"TaxConfig\" ORDER BY name ASC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| TaxDto { id: r.get("id"), name: r.get("name"), rate: r.get("rate") }).collect();
    Ok(AxumJson(items))
}

async fn create(State(state): State<Arc<AppState>>, Json(req): Json<CreateTax>) -> Result<AxumJson<TaxDto>> {
    let id = Uuid::new_v4().to_string();
    sqlx::query("INSERT INTO \"TaxConfig\" (id, name, rate, createdAt, updatedAt) VALUES ($1,$2,$3,NOW(),NOW())")
        .bind(&id).bind(&req.name).bind(&req.rate).execute(&state.pool).await.map_err(AppError::Db)?;
    Ok(AxumJson(TaxDto { id, name: req.name, rate: req.rate }))
}

async fn update(State(state): State<Arc<AppState>>, Path(id): Path<String>, Json(req): Json<UpdateTax>) -> Result<AxumJson<TaxDto>> {
    sqlx::query("UPDATE \"TaxConfig\" SET name = COALESCE($1, name), rate = COALESCE($2, rate), updatedAt = NOW() WHERE id = $3")
        .bind(&req.name).bind(&req.rate).bind(&id).execute(&state.pool).await.map_err(AppError::Db)?;
    let row = sqlx::query("SELECT id, name, rate FROM \"TaxConfig\" WHERE id = $1").bind(&id).fetch_one(&state.pool).await.map_err(AppError::Db)?;
    Ok(AxumJson(TaxDto { id: row.get("id"), name: row.get("name"), rate: row.get("rate") }))
}

async fn remove(State(state): State<Arc<AppState>>, Path(id): Path<String>) -> Result<StatusCode> {
    sqlx::query("DELETE FROM \"TaxConfig\" WHERE id = $1").bind(&id).execute(&state.pool).await.map_err(AppError::Db)?;
    Ok(StatusCode::NO_CONTENT)
}