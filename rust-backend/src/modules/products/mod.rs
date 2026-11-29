use axum::{extract::{State, Path, Json}, routing::{get, put}, Json as AxumJson, Router};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Deserialize)]
struct CreateProduct { name: String, price: String, category_id: Option<String> }

#[derive(Deserialize)]
struct UpdateProduct { name: Option<String>, price: Option<String> }

#[derive(Serialize)]
struct ProductDto { id: String, name: String, price: String }

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/", get(list).post(create))
        .route("/:id", put(update).delete(remove))
}

async fn list(State(state): State<Arc<AppState>>) -> Result<AxumJson<Vec<ProductDto>>> {
    let rows = sqlx::query("SELECT id, name, price FROM \"MenuItem\" WHERE \"deletedAt\" IS NULL ORDER BY name ASC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| ProductDto { id: r.get("id"), name: r.get("name"), price: r.get("price") }).collect();
    Ok(AxumJson(items))
}

async fn create(State(state): State<Arc<AppState>>, Json(req): Json<CreateProduct>) -> Result<AxumJson<ProductDto>> {
    let id = Uuid::new_v4().to_string();
    sqlx::query("INSERT INTO \"MenuItem\" (id, name, price, \"categoryId\", available, \"createdAt\", \"updatedAt\") VALUES ($1,$2,$3,$4,true,NOW(),NOW())")
        .bind(&id).bind(&req.name).bind(&req.price).bind(&req.category_id).execute(&state.pool).await.map_err(AppError::Db)?;
    Ok(AxumJson(ProductDto { id, name: req.name, price: req.price }))
}

async fn update(State(state): State<Arc<AppState>>, Path(id): Path<String>, Json(req): Json<UpdateProduct>) -> Result<AxumJson<ProductDto>> {
    sqlx::query("UPDATE \"MenuItem\" SET name = COALESCE($1, name), price = COALESCE($2, price), \"updatedAt\" = NOW() WHERE id = $3")
        .bind(&req.name).bind(&req.price).bind(&id).execute(&state.pool).await.map_err(AppError::Db)?;
    let row = sqlx::query("SELECT id, name, price FROM \"MenuItem\" WHERE id = $1")
        .bind(&id).fetch_one(&state.pool).await.map_err(AppError::Db)?;
    Ok(AxumJson(ProductDto { id: row.get("id"), name: row.get("name"), price: row.get("price") }))
}

async fn remove(State(state): State<Arc<AppState>>, Path(id): Path<String>) -> Result<StatusCode> {
    sqlx::query("UPDATE \"MenuItem\" SET \"deletedAt\" = NOW() WHERE id = $1").bind(&id).execute(&state.pool).await.map_err(AppError::Db)?;
    Ok(StatusCode::NO_CONTENT)
}