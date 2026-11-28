use axum::{extract::State, routing::{get, post}, Json, Router};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Deserialize)]
struct CreateProduct { name: String, price: String, category_id: Option<String> }

#[derive(Serialize)]
struct ProductDto { id: String, name: String, price: String }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/", get(list).post(create)) }

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<ProductDto>>> {
    let rows = sqlx::query("SELECT id, name, price FROM \"MenuItem\" WHERE deletedAt IS NULL ORDER BY name ASC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| ProductDto { id: r.get("id"), name: r.get("name"), price: r.get("price") }).collect();
    Ok(Json(items))
}

async fn create(State(state): State<Arc<AppState>>, Json(req): Json<CreateProduct>) -> Result<Json<ProductDto>> {
    let id = Uuid::new_v4().to_string();
    sqlx::query("INSERT INTO \"MenuItem\" (id, name, price, categoryId, available, createdAt, updatedAt) VALUES ($1,$2,$3,$4,true,NOW(),NOW())")
        .bind(&id).bind(&req.name).bind(&req.price).bind(&req.category_id)
        .execute(&state.pool).await.map_err(AppError::Db)?;
    Ok(Json(ProductDto { id, name: req.name, price: req.price }))
}