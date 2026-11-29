use axum::{extract::State, routing::get, Json, Router};
use serde::Deserialize;
use serde_json::json;
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::AppState;
use crate::errors::{AppError, Result};
use crate::modules::reports;

#[derive(Deserialize)]
pub struct AdjustStock {
    #[serde(alias = "ingredientId")]
    ingredient_id: String,
    #[serde(alias = "branchId")]
    branch_id: String,
    quantity: f64,
}

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/", get(list).post(adjust))
        .route("/adjust", axum::routing::post(adjust))
        .route("/set", axum::routing::put(set_stock))
        .route("/reorder/alerts", get(reports::reorder_alerts))
}

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<serde_json::Value>> {
    let rows = sqlx::query(
        r#"SELECT row_to_json(t) AS value FROM (
               SELECT id, "branchId", "ingredientId", quantity, "updatedAt"
               FROM "Inventory" ORDER BY "ingredientId" ASC LIMIT 200) t"#,
    )
    .fetch_all(&state.pool)
    .await
    .map_err(AppError::Db)?;
    let values: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|row| row.get::<serde_json::Value, _>("value"))
        .collect();
    Ok(Json(serde_json::Value::Array(values)))
}

pub async fn adjust(
    State(state): State<Arc<AppState>>,
    Json(req): Json<AdjustStock>,
) -> Result<Json<serde_json::Value>> {
    let mut tx = state.pool.begin().await.map_err(AppError::Db)?;
    sqlx::query(
        r#"INSERT INTO "StockAdjustment" (id, "branchId", "ingredientId", type, quantity, "createdAt")
           VALUES ($1,$2,$3,'ADJUSTMENT',$4,NOW())"#,
    )
    .bind(Uuid::new_v4().to_string())
    .bind(&req.branch_id)
    .bind(&req.ingredient_id)
    .bind(req.quantity)
    .execute(&mut *tx)
    .await
    .map_err(AppError::Db)?;
    sqlx::query(
        r#"UPDATE "Inventory" SET quantity = quantity + $1, "updatedAt" = NOW()
           WHERE "branchId" = $2 AND "ingredientId" = $3"#,
    )
    .bind(req.quantity)
    .bind(&req.branch_id)
    .bind(&req.ingredient_id)
    .execute(&mut *tx)
    .await
    .map_err(AppError::Db)?;
    tx.commit().await.map_err(AppError::Db)?;
    let new_quantity: f64 = sqlx::query_scalar(
        r#"SELECT quantity::float8 FROM "Inventory"
           WHERE "branchId" = $1 AND "ingredientId" = $2"#,
    )
    .bind(&req.branch_id)
    .bind(&req.ingredient_id)
    .fetch_one(&state.pool)
    .await
    .map_err(AppError::Db)?;
    let _ = state
        .tx
        .send(format!("inventory:updated:{}", req.ingredient_id));
    Ok(Json(
        json!({ "ingredientId": req.ingredient_id, "quantity": new_quantity }),
    ))
}

pub async fn set_stock(
    State(state): State<Arc<AppState>>,
    Json(req): Json<AdjustStock>,
) -> Result<Json<serde_json::Value>> {
    if req.quantity < 0.0 {
        return Err(AppError::BadRequest(
            "Stock quantity cannot be negative.".to_string(),
        ));
    }
    let mut tx = state.pool.begin().await.map_err(AppError::Db)?;
    sqlx::query(
        r#"INSERT INTO "StockAdjustment" (id, "branchId", "ingredientId", type, quantity, "createdAt")
           VALUES ($1,$2,$3,'SET',$4,NOW())"#,
    )
    .bind(Uuid::new_v4().to_string())
    .bind(&req.branch_id)
    .bind(&req.ingredient_id)
    .bind(req.quantity)
    .execute(&mut *tx)
    .await
    .map_err(AppError::Db)?;
    sqlx::query(
        r#"UPDATE "Inventory" SET quantity = $1, "updatedAt" = NOW()
           WHERE "branchId" = $2 AND "ingredientId" = $3"#,
    )
    .bind(req.quantity)
    .bind(&req.branch_id)
    .bind(&req.ingredient_id)
    .execute(&mut *tx)
    .await
    .map_err(AppError::Db)?;
    tx.commit().await.map_err(AppError::Db)?;
    Ok(Json(
        json!({ "ingredientId": req.ingredient_id, "quantity": req.quantity }),
    ))
}
