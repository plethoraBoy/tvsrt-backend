use axum::{extract::State, routing::{get, post}, Json, Router};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Deserialize)]
struct AdjustStock { ingredient_id: String, branch_id: String, quantity: f64 }

#[derive(Serialize)]
struct InventoryDto { ingredient_id: String, quantity: f64 }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/", get(list).post(adjust)) }

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<InventoryDto>>> {
    let rows = sqlx::query("SELECT ingredientId, quantity FROM \"Inventory\" ORDER BY ingredientId ASC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| InventoryDto { ingredient_id: r.get("ingredientId"), quantity: r.get::<f64, _>("quantity") }).collect();
    Ok(Json(items))
}

async fn adjust(State(state): State<Arc<AppState>>, Json(req): Json<AdjustStock>) -> Result<Json<InventoryDto>> {
    let mut tx = state.pool.begin().await.map_err(AppError::Db)?;
    let id = Uuid::new_v4().to_string();
    sqlx::query("INSERT INTO \"StockAdjustment\" (id, branchId, ingredientId, type, quantity, createdAt) VALUES ($1,$2,$3,'ADJUSTMENT',$4,NOW())")
        .bind(&id).bind(&req.branch_id).bind(&req.ingredient_id).bind(req.quantity)
        .execute(&mut *tx).await.map_err(AppError::Db)?;
    sqlx::query("UPDATE \"Inventory\" SET quantity = quantity + $1, updatedAt = NOW() WHERE branchId = $2 AND ingredientId = $3")
        .bind(req.quantity).bind(&req.branch_id).bind(&req.ingredient_id)
        .execute(&mut *tx).await.map_err(AppError::Db)?;
    tx.commit().await.map_err(AppError::Db)?;
    let new_qty: f64 = sqlx::query_scalar("SELECT quantity::float8 FROM \"Inventory\" WHERE branchId = $1 AND ingredientId = $2")
        .bind(&req.branch_id).bind(&req.ingredient_id).fetch_one(&state.pool).await.map_err(AppError::Db)?;
    let _ = state.tx.send(format!("inventory:updated:{}", req.ingredient_id));
    Ok(Json(InventoryDto { ingredient_id: req.ingredient_id, quantity: new_qty }))
}