use axum::http::StatusCode;
use axum::{
    extract::{Extension, Json, State},
    http::HeaderMap,
    response::IntoResponse,
    routing::{get, post},
    Router,
};
use serde::{Deserialize, Deserializer, Serialize};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::{audit, money, AppState, CurrentUser};
use crate::errors::{AppError, Result};

/// The POS sends money as a decimal string; other clients send a JSON number.
fn money_amount<'de, D>(deserializer: D) -> std::result::Result<f64, D::Error>
where
    D: Deserializer<'de>,
{
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Amount {
        Number(f64),
        Text(String),
    }
    match Amount::deserialize(deserializer)? {
        Amount::Number(value) => Ok(value),
        Amount::Text(value) => value.trim().parse().map_err(serde::de::Error::custom),
    }
}

#[derive(Deserialize, Debug)]
struct CreatePayment {
    #[serde(alias = "orderId")]
    order_id: String,
    method: String,
    #[serde(deserialize_with = "money_amount")]
    amount: f64,
}

#[derive(Deserialize)]
struct RefundRequest {
    #[serde(alias = "orderId")]
    order_id: String,
    #[serde(deserialize_with = "money_amount")]
    amount: f64,
    reason: String,
}

#[derive(Serialize, Deserialize, Clone)]
struct PaymentDto {
    id: String,
    order_id: String,
    method: String,
    amount: f64,
    status: String,
}

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/", get(list).post(create))
        .route("/order/:orderId", get(by_order))
        .route("/refund", post(refund))
}

async fn by_order(
    State(state): State<Arc<AppState>>,
    axum::extract::Path(order_id): axum::extract::Path<String>,
) -> Result<Json<Vec<PaymentDto>>> {
    let rows = sqlx::query(
        "SELECT id, \"orderId\", method, amount::float8 AS amount, status FROM \"Payment\" WHERE \"orderId\" = $1 ORDER BY \"createdAt\" DESC",
    )
    .bind(&order_id)
    .fetch_all(&state.pool)
    .await
    .map_err(AppError::Db)?;
    let items = rows
        .into_iter()
        .map(|r| PaymentDto {
            id: r.get("id"),
            order_id: r.get("orderId"),
            method: r.get("method"),
            amount: r.get("amount"),
            status: r.get("status"),
        })
        .collect();
    Ok(Json(items))
}

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<PaymentDto>>> {
    let rows = sqlx::query("SELECT id, \"orderId\", method, amount::float8 AS amount, status FROM \"Payment\" ORDER BY \"createdAt\" DESC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows
        .into_iter()
        .map(|r| PaymentDto {
            id: r.get("id"),
            order_id: r.get("orderId"),
            method: r.get("method"),
            amount: r.get("amount"),
            status: r.get("status"),
        })
        .collect();
    Ok(Json(items))
}

async fn create(
    State(state): State<Arc<AppState>>,
    Extension(actor): Extension<CurrentUser>,
    headers: HeaderMap,
    Json(req): Json<CreatePayment>,
) -> Result<impl IntoResponse> {
    let idem_key = headers
        .get("Idempotency-Key")
        .and_then(|h| h.to_str().ok())
        .map(|s| s.to_string());
    let payload_hash = format!("{:?}", req);
    if let Some(key) = &idem_key {
        let existing = sqlx::query("SELECT response, status, \"requestHash\" FROM \"IdempotencyKey\" WHERE scope = 'payments.record' AND key = $1")
            .bind(key).fetch_optional(&state.pool).await.map_err(AppError::Db)?;
        if let Some(row) = existing {
            let status: String = row.get("status");
            let hash: String = row.get("requestHash");
            if status == "COMPLETED" {
                if hash != payload_hash {
                    return Err(AppError::BadRequest(
                        "Idempotency-Key was already used with a different payload.".to_string(),
                    ));
                }
                let resp: String = row.get("response");
                if let Ok(dto) = serde_json::from_str::<PaymentDto>(&resp) {
                    return Ok((StatusCode::OK, Json(dto)).into_response());
                }
            }
            if status == "FAILED" {
                return Err(AppError::BadRequest(
                    "Idempotency-Key request previously failed; retry with a new key".to_string(),
                ));
            }
        }
        sqlx::query("INSERT INTO \"IdempotencyKey\" (id, scope, key, \"requestHash\", status, \"expiresAt\") VALUES ($1, 'payments.record', $2, $3, 'PENDING', NOW() + INTERVAL '24 hours') ON CONFLICT DO NOTHING")
            .bind(Uuid::new_v4().to_string()).bind(key).bind(&payload_hash).execute(&state.pool).await.map_err(AppError::Db)?;
    }

    let mut tx = state.pool.begin().await.map_err(AppError::Db)?;
    let order: Option<(f64, String)> = sqlx::query_as(
        "SELECT total::float8, status FROM \"Order\" WHERE id = $1 AND \"deletedAt\" IS NULL",
    )
    .bind(&req.order_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(AppError::Db)?;
    let (total, order_status) = order.ok_or(AppError::NotFound)?;
    if order_status == "CANCELLED" {
        return Err(AppError::BadRequest(
            "Cannot pay a cancelled order.".to_string(),
        ));
    }
    let paid: f64 = sqlx::query_scalar(
        "SELECT COALESCE(SUM(amount::float8), 0) FROM \"Payment\" WHERE \"orderId\" = $1 AND status = 'SUCCESS'",
    )
    .bind(&req.order_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(AppError::Db)?;
    money::validate_payment(req.amount, total, paid)?;

    let id = Uuid::new_v4().to_string();
    sqlx::query("INSERT INTO \"Payment\" (id, \"orderId\", method, amount, status, \"createdAt\") VALUES ($1,$2,$3,$4,'SUCCESS',NOW())")
        .bind(&id).bind(&req.order_id).bind(&req.method).bind(req.amount)
        .execute(&mut *tx).await.map_err(AppError::Db)?;
    if money::is_fully_paid(total, paid + req.amount) {
        sqlx::query(
            "UPDATE \"Order\" SET status = 'COMPLETED', \"updatedAt\" = NOW() WHERE id = $1",
        )
        .bind(&req.order_id)
        .execute(&mut *tx)
        .await
        .map_err(AppError::Db)?;
    }
    tx.commit().await.map_err(AppError::Db)?;
    audit::record(
        &state.pool, Some(&actor.0), "CREATE", "Payment", Some(&id),
        Some(serde_json::json!({ "orderId": req.order_id, "amount": req.amount, "method": req.method })),
    ).await.map_err(AppError::Db)?;

    let dto = PaymentDto {
        id: id.clone(),
        order_id: req.order_id.clone(),
        method: req.method.clone(),
        amount: req.amount,
        status: "SUCCESS".to_string(),
    };
    if let Some(key) = &idem_key {
        let resp_json = serde_json::to_string(&dto).unwrap_or_default();
        sqlx::query("UPDATE \"IdempotencyKey\" SET status = 'COMPLETED', response = $1 WHERE scope = 'payments.record' AND key = $2")
            .bind(&resp_json).bind(key).execute(&state.pool).await.map_err(AppError::Db)?;
    }
    let _ = state.tx.send(format!("payment:new:{}", id));
    Ok((StatusCode::CREATED, Json(dto)).into_response())
}

async fn refund(
    State(state): State<Arc<AppState>>,
    Extension(actor): Extension<CurrentUser>,
    Json(req): Json<RefundRequest>,
) -> Result<impl IntoResponse> {
    let mut tx = state.pool.begin().await.map_err(AppError::Db)?;
    let paid: f64 = sqlx::query_scalar(
        "SELECT COALESCE(SUM(amount::float8), 0) FROM \"Payment\" WHERE \"orderId\" = $1 AND status = 'SUCCESS'",
    )
    .bind(&req.order_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(AppError::Db)?;
    let refunded: f64 = sqlx::query_scalar(
        "SELECT COALESCE(SUM(amount::float8), 0) FROM \"Refund\" WHERE \"orderId\" = $1",
    )
    .bind(&req.order_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(AppError::Db)?;
    money::validate_refund(req.amount, paid, refunded)?;
    let id = Uuid::new_v4().to_string();
    sqlx::query("INSERT INTO \"Refund\" (id, \"orderId\", amount, reason, \"createdAt\") VALUES ($1,$2,$3,$4,NOW())")
        .bind(&id).bind(&req.order_id).bind(req.amount).bind(&req.reason)
        .execute(&mut *tx).await.map_err(AppError::Db)?;
    tx.commit().await.map_err(AppError::Db)?;
    audit::record(
        &state.pool,
        Some(&actor.0),
        "REFUND",
        "Payment",
        Some(&id),
        Some(serde_json::json!({ "orderId": req.order_id, "amount": req.amount })),
    )
    .await
    .map_err(AppError::Db)?;
    Ok((
        StatusCode::CREATED,
        Json(
            serde_json::json!({"id": id, "orderId": req.order_id, "amount": req.amount, "reason": req.reason}),
        ),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_amount_as_number_or_decimal_string() {
        let from_number: CreatePayment =
            serde_json::from_str(r#"{"orderId":"o1","method":"CASH","amount":120.5}"#)
                .expect("numeric amount");
        let from_string: CreatePayment =
            serde_json::from_str(r#"{"orderId":"o1","method":"CASH","amount":"120.50"}"#)
                .expect("string amount");
        assert_eq!(from_number.amount, 120.5);
        assert_eq!(from_string.amount, 120.5);
    }
}
