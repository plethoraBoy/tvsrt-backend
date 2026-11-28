use axum::{extract::{State, Json}, routing::{get, post}, response::IntoResponse, Router};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Deserialize)]
struct CreatePayment { order_id: String, method: String, amount: f64 }

#[derive(Deserialize)]
struct RefundRequest { order_id: String, amount: f64, reason: String }

#[derive(Serialize)]
struct PaymentDto { id: String, order_id: String, method: String, amount: String, status: String }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/", get(list).post(create)).route("/refund", post(refund)) }

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<PaymentDto>>> {
    let rows = sqlx::query("SELECT id, orderId, method, amount, status FROM \"Payment\" ORDER BY createdAt DESC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| PaymentDto { id: r.get("id"), order_id: r.get("orderId"), method: r.get("method"), amount: r.get("amount"), status: r.get("status") }).collect();
    Ok(Json(items))
}

async fn create(State(state): State<Arc<AppState>>, Json(req): Json<CreatePayment>) -> Result<Json<PaymentDto>> {
    let mut tx = state.pool.begin().await.map_err(AppError::Db)?;
    let id = Uuid::new_v4().to_string();
    sqlx::query("INSERT INTO \"Payment\" (id, orderId, method, amount, status, createdAt) VALUES ($1,$2,$3,$4,'SUCCESS',NOW())")
        .bind(&id).bind(&req.order_id).bind(&req.method).bind(req.amount)
        .execute(&mut *tx).await.map_err(AppError::Db)?;
    sqlx::query("UPDATE \"Order\" SET status = 'COMPLETED', updatedAt = NOW() WHERE id = $1")
        .bind(&req.order_id).execute(&mut *tx).await.map_err(AppError::Db)?;
    tx.commit().await.map_err(AppError::Db)?;
    let _ = state.tx.send(format!("payment:new:{}", id));
    Ok(Json(PaymentDto { id, order_id: req.order_id, method: req.method, amount: req.amount.to_string(), status: "SUCCESS".to_string() }))
}

async fn refund(State(state): State<Arc<AppState>>, Json(req): Json<RefundRequest>) -> Result<impl IntoResponse> {
    let mut tx = state.pool.begin().await.map_err(AppError::Db)?;
    let id = Uuid::new_v4().to_string();
    sqlx::query("INSERT INTO \"Refund\" (id, orderId, amount, reason, createdAt) VALUES ($1,$2,$3,$4,NOW())")
        .bind(&id).bind(&req.order_id).bind(req.amount).bind(&req.reason)
        .execute(&mut *tx).await.map_err(AppError::Db)?;
    tx.commit().await.map_err(AppError::Db)?;
    Ok((StatusCode::CREATED, Json(serde_json::json!({"id": id, "orderId": req.order_id, "amount": req.amount, "reason": req.reason}))))
}