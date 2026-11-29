use axum::{extract::{State, Json}, http::HeaderMap, routing::{get, post}, response::IntoResponse, Router};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Deserialize, Debug)]
struct CreatePayment { #[serde(alias = "orderId")] order_id: String, method: String, amount: f64 }

#[derive(Deserialize)]
struct RefundRequest { order_id: String, amount: f64, reason: String }

#[derive(Serialize, Deserialize, Clone)]
struct PaymentDto { id: String, order_id: String, method: String, amount: f64, status: String }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/", get(list).post(create)).route("/refund", post(refund)) }

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<PaymentDto>>> {
    let rows = sqlx::query("SELECT id, \"orderId\", method, amount::float8 AS amount, status FROM \"Payment\" ORDER BY \"createdAt\" DESC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| PaymentDto { id: r.get("id"), order_id: r.get("orderId"), method: r.get("method"), amount: r.get("amount"), status: r.get("status") }).collect();
    Ok(Json(items))
}

async fn create(State(state): State<Arc<AppState>>, headers: HeaderMap, Json(req): Json<CreatePayment>) -> Result<impl IntoResponse> {
    let idem_key = headers.get("Idempotency-Key").and_then(|h| h.to_str().ok()).map(|s| s.to_string());
    if let Some(key) = &idem_key {
        let existing = sqlx::query("SELECT response, status FROM \"IdempotencyKey\" WHERE scope = 'payments.record' AND key = $1")
            .bind(key).fetch_optional(&state.pool).await.map_err(AppError::Db)?;
        if let Some(row) = existing {
            let status: String = row.get("status");
            if status == "COMPLETED" {
                let resp: String = row.get("response");
                if let Ok(dto) = serde_json::from_str::<PaymentDto>(&resp) {
                    return Ok((StatusCode::OK, Json(dto)).into_response());
                }
            }
            if status == "FAILED" {
                return Err(AppError::BadRequest("Idempotency-Key request previously failed; retry with a new key".to_string()));
            }
        }
        let payload_hash = format!("{:?}", req);
        sqlx::query("INSERT INTO \"IdempotencyKey\" (scope, key, requestHash, status, expiresAt) VALUES ('payments.record', $1, $2, 'PENDING', NOW() + INTERVAL '24 hours') ON CONFLICT DO NOTHING")
            .bind(key).bind(payload_hash).execute(&state.pool).await.map_err(AppError::Db)?;
    }

    let mut tx = state.pool.begin().await.map_err(AppError::Db)?;
    let id = Uuid::new_v4().to_string();
    sqlx::query("INSERT INTO \"Payment\" (id, \"orderId\", method, amount, status, \"createdAt\") VALUES ($1,$2,$3,$4,'SUCCESS',NOW())")
        .bind(&id).bind(&req.order_id).bind(&req.method).bind(req.amount)
        .execute(&mut *tx).await.map_err(AppError::Db)?;
    sqlx::query("UPDATE \"Order\" SET status = 'COMPLETED', \"updatedAt\" = NOW() WHERE id = $1")
        .bind(&req.order_id).execute(&mut *tx).await.map_err(AppError::Db)?;
    tx.commit().await.map_err(AppError::Db)?;

    let dto = PaymentDto { id: id.clone(), order_id: req.order_id.clone(), method: req.method.clone(), amount: req.amount, status: "SUCCESS".to_string() };
    if let Some(key) = &idem_key {
        let resp_json = serde_json::to_string(&dto).unwrap_or_default();
        sqlx::query("UPDATE \"IdempotencyKey\" SET status = 'COMPLETED', response = $1 WHERE scope = 'payments.record' AND key = $2")
            .bind(&resp_json).bind(key).execute(&state.pool).await.map_err(AppError::Db)?;
    }
    let _ = state.tx.send(format!("payment:new:{}", id));
    Ok((StatusCode::CREATED, Json(dto)).into_response())
}

async fn refund(State(state): State<Arc<AppState>>, Json(req): Json<RefundRequest>) -> Result<impl IntoResponse> {
    let mut tx = state.pool.begin().await.map_err(AppError::Db)?;
    let id = Uuid::new_v4().to_string();
    sqlx::query("INSERT INTO \"Refund\" (id, \"orderId\", amount, reason, \"createdAt\") VALUES ($1,$2,$3,$4,NOW())")
        .bind(&id).bind(&req.order_id).bind(req.amount).bind(&req.reason)
        .execute(&mut *tx).await.map_err(AppError::Db)?;
    tx.commit().await.map_err(AppError::Db)?;
    Ok((StatusCode::CREATED, Json(serde_json::json!({"id": id, "orderId": req.order_id, "amount": req.amount, "reason": req.reason}))))
}