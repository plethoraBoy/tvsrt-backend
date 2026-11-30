use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    routing::get,
    Json, Router,
};
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::{json, Value};
use skyview_common::ApiError;
use sqlx::{PgPool, Row};
use std::{net::SocketAddr, sync::Arc, time::Duration};
use uuid::Uuid;

const EPSILON: f64 = 0.005;

#[derive(Clone)]
struct AppState {
    pool: PgPool,
}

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

#[derive(Deserialize, Serialize)]
struct CreatePayment {
    #[serde(alias = "order_id", alias = "orderId")]
    order_id: String,
    method: String,
    #[serde(deserialize_with = "money_amount")]
    amount: f64,
}

#[derive(Deserialize, Serialize)]
struct RefundRequest {
    #[serde(alias = "order_id", alias = "orderId")]
    order_id: String,
    #[serde(deserialize_with = "money_amount")]
    amount: f64,
    reason: String,
}

#[derive(Serialize, Deserialize)]
struct PaymentDto {
    id: String,
    order_id: String,
    method: String,
    amount: f64,
    status: String,
}

fn payment_dto(row: &sqlx::postgres::PgRow) -> PaymentDto {
    PaymentDto {
        id: row.get("id"),
        order_id: row.get("orderId"),
        method: row.get("method"),
        amount: row.get("amount"),
        status: row.get("status"),
    }
}

async fn list_payments(
    State(state): State<Arc<AppState>>,
) -> Result<Json<Vec<PaymentDto>>, ApiError> {
    let rows = sqlx::query(
        r#"SELECT id, "orderId", method, amount::float8 AS amount, status FROM "Payment" ORDER BY "createdAt" DESC LIMIT 100"#,
    )
    .fetch_all(&state.pool)
    .await
    .map_err(|_| ApiError::Internal)?;
    Ok(Json(rows.iter().map(payment_dto).collect()))
}

async fn by_order(
    State(state): State<Arc<AppState>>,
    Path(order_id): Path<String>,
) -> Result<Json<Vec<PaymentDto>>, ApiError> {
    let rows = sqlx::query(
        r#"SELECT id, "orderId", method, amount::float8 AS amount, status FROM "Payment" WHERE "orderId" = $1 ORDER BY "createdAt" DESC"#,
    )
    .bind(&order_id)
    .fetch_all(&state.pool)
    .await
    .map_err(|_| ApiError::Internal)?;
    Ok(Json(rows.iter().map(payment_dto).collect()))
}

async fn create_payment(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(req): Json<CreatePayment>,
) -> Result<(StatusCode, Json<PaymentDto>), ApiError> {
    let idem_key = headers
        .get("idempotency-key")
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    let expected_hash = json!(&req).to_string();
    if let Some(key) = &idem_key {
        let existing: Option<(String, String)> = sqlx::query_as(
            r#"SELECT response, "requestHash" FROM "IdempotencyKey" WHERE scope = 'payments.record' AND key = $1"#,
        )
        .bind(key)
        .fetch_optional(&state.pool)
        .await
        .map_err(|error| {
            tracing::error!(error = %error, "idempotency lookup failed");
            ApiError::Internal
        })?;
        if let Some((response, hash)) = existing {
            if hash != expected_hash {
                return Err(ApiError::Conflict(
                    "Idempotency key used with a different payload".to_string(),
                ));
            }
            if let Ok(dto) = serde_json::from_str::<PaymentDto>(&response) {
                return Ok((StatusCode::OK, Json(dto)));
            }
        }
        sqlx::query(
            r#"INSERT INTO "IdempotencyKey" (id, scope, key, "requestHash", status, "expiresAt")
               VALUES ($1,'payments.record',$2,$3,'PENDING',NOW() + INTERVAL '24 hours')
               ON CONFLICT DO NOTHING"#,
        )
        .bind(Uuid::new_v4().to_string())
        .bind(key)
        .bind(&expected_hash)
        .execute(&state.pool)
        .await
        .map_err(|_| ApiError::Internal)?;
    }

    let mut tx = state.pool.begin().await.map_err(|_| ApiError::Internal)?;
    let order: Option<(f64, String)> = sqlx::query_as(
        r#"SELECT total::float8, status FROM "Order" WHERE id = $1 AND "deletedAt" IS NULL"#,
    )
    .bind(&req.order_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|_| ApiError::Internal)?;
    let (total, order_status) = order.ok_or(ApiError::NotFound)?;
    if order_status == "CANCELLED" {
        return Err(ApiError::BadRequest(
            "Cannot pay a cancelled order".to_string(),
        ));
    }
    if !req.amount.is_finite() || req.amount <= 0.0 {
        return Err(ApiError::BadRequest(
            "Payment amount must be greater than zero".to_string(),
        ));
    }
    let already_paid: f64 = sqlx::query_scalar(
        r#"SELECT COALESCE(SUM(amount::float8),0) FROM "Payment" WHERE "orderId" = $1 AND status = 'SUCCESS'"#,
    )
    .bind(&req.order_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|_| ApiError::Internal)?;
    if already_paid + req.amount > total + EPSILON {
        return Err(ApiError::BadRequest(
            "Payment exceeds outstanding order total".to_string(),
        ));
    }

    let id = Uuid::new_v4().to_string();
    sqlx::query(
        r#"INSERT INTO "Payment" (id,"orderId",method,amount,status,"createdAt") VALUES ($1,$2,$3,$4,'SUCCESS',NOW())"#,
    )
    .bind(&id)
    .bind(&req.order_id)
    .bind(&req.method)
    .bind(req.amount)
    .execute(&mut *tx)
    .await
    .map_err(|error| {
        tracing::error!(error = %error, "payment insert failed");
        ApiError::Internal
    })?;
    if already_paid + req.amount + EPSILON >= total {
        sqlx::query(
            r#"UPDATE "Order" SET status = 'COMPLETED', "updatedAt" = NOW() WHERE id = $1"#,
        )
        .bind(&req.order_id)
        .execute(&mut *tx)
        .await
        .map_err(|_| ApiError::Internal)?;
    }
    tx.commit().await.map_err(|_| ApiError::Internal)?;

    let row = sqlx::query(
        r#"SELECT id, "orderId", method, amount::float8 AS amount, status FROM "Payment" WHERE id = $1"#,
    )
    .bind(&id)
    .fetch_one(&state.pool)
    .await
    .map_err(|_| ApiError::Internal)?;
    let dto = payment_dto(&row);
    if let Some(key) = idem_key {
        sqlx::query(
            r#"UPDATE "IdempotencyKey" SET status = 'COMPLETED', response = $1 WHERE scope = 'payments.record' AND key = $2"#,
        )
        .bind(serde_json::to_string(&dto).unwrap_or_default())
        .bind(key)
        .execute(&state.pool)
        .await
        .map_err(|_| ApiError::Internal)?;
    }
    Ok((StatusCode::CREATED, Json(dto)))
}

async fn refund(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(req): Json<RefundRequest>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    let idem_key = headers
        .get("idempotency-key")
        .and_then(|value| value.to_str().ok())
        .map(str::to_string);
    let expected_hash = json!(&req).to_string();
    if let Some(key) = &idem_key {
        let existing: Option<(String, String)> = sqlx::query_as(
            r#"SELECT response, "requestHash" FROM "IdempotencyKey" WHERE scope='payments.refund' AND key=$1"#,
        )
        .bind(key)
        .fetch_optional(&state.pool)
        .await
        .map_err(|_| ApiError::Internal)?;
        if let Some((response, hash)) = existing {
            if hash != expected_hash {
                return Err(ApiError::Conflict(
                    "Idempotency key used with a different payload".to_string(),
                ));
            }
            if let Ok(dto) = serde_json::from_str::<Value>(&response) {
                return Ok((StatusCode::OK, Json(dto)));
            }
        }
        sqlx::query(
            r#"INSERT INTO "IdempotencyKey" (id,scope,key,"requestHash",status,"expiresAt")
               VALUES ($1,'payments.refund',$2,$3,'PENDING',NOW() + INTERVAL '24 hours')
               ON CONFLICT DO NOTHING"#,
        )
        .bind(Uuid::new_v4().to_string())
        .bind(key)
        .bind(&expected_hash)
        .execute(&state.pool)
        .await
        .map_err(|_| ApiError::Internal)?;
    }
    let mut tx = state.pool.begin().await.map_err(|_| ApiError::Internal)?;
    let paid: f64 = sqlx::query_scalar(
        r#"SELECT COALESCE(SUM(amount::float8),0) FROM "Payment" WHERE "orderId" = $1 AND status = 'SUCCESS'"#,
    )
    .bind(&req.order_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|_| ApiError::Internal)?;
    let refunded: f64 = sqlx::query_scalar(
        r#"SELECT COALESCE(SUM(amount::float8),0) FROM "Refund" WHERE "orderId" = $1"#,
    )
    .bind(&req.order_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|_| ApiError::Internal)?;
    if !req.amount.is_finite() || req.amount <= 0.0 || refunded + req.amount > paid + EPSILON {
        return Err(ApiError::BadRequest(
            "Invalid or excessive refund amount".to_string(),
        ));
    }
    let id = Uuid::new_v4().to_string();
    sqlx::query(r#"INSERT INTO "Refund" (id,"orderId",amount,reason,"createdAt") VALUES ($1,$2,$3,$4,NOW())"#)
        .bind(&id)
        .bind(&req.order_id)
        .bind(req.amount)
        .bind(&req.reason)
        .execute(&mut *tx)
        .await
        .map_err(|_| ApiError::Internal)?;
    tx.commit().await.map_err(|_| ApiError::Internal)?;
    let dto = json!({"id":id,"orderId":req.order_id,"amount":req.amount,"reason":req.reason});
    if let Some(key) = &idem_key {
        sqlx::query(
            r#"UPDATE "IdempotencyKey" SET status='COMPLETED',response=$1,resourceId=$2
               WHERE scope='payments.refund' AND key=$3"#,
        )
        .bind(dto.to_string())
        .bind(&id)
        .bind(key)
        .execute(&state.pool)
        .await
        .map_err(|_| ApiError::Internal)?;
    }
    Ok((StatusCode::CREATED, Json(dto)))
}

async fn list_refunds(State(state): State<Arc<AppState>>) -> Result<Json<Vec<Value>>, ApiError> {
    let rows = sqlx::query(
        r#"SELECT json_build_object('id',id,'orderId',"orderId",'amount',amount::float8,
               'reason',reason,'userId',"userId",'createdAt',"createdAt") AS value
           FROM "Refund" ORDER BY "createdAt" DESC LIMIT 200"#,
    )
    .fetch_all(&state.pool)
    .await
    .map_err(|_| ApiError::Internal)?;
    Ok(Json(rows.into_iter().map(|row| row.get("value")).collect()))
}

fn app(state: Arc<AppState>) -> Router {
    Router::new()
        .route(
            "/health",
            get(|| async { Json(json!({"status":"ok","service":"payments"})) }),
        )
        .route("/ready", get(|| async { Json(json!({"ready":true})) }))
        .route("/api/v1/payments", get(list_payments).post(create_payment))
        .route("/api/v1/payments/order/:orderId", get(by_order))
        .route("/api/v1/payments/refund", axum::routing::post(refund))
        .route("/api/v1/payments/refunds", get(list_refunds))
        .with_state(state)
}

#[tokio::main]
async fn main() {
    skyview_observability::init("payments-service");
    let url = std::env::var("DATABASE_URL").expect("DATABASE_URL required");
    let pool = sqlx::postgres::PgPoolOptions::new()
        .max_connections(1)
        .acquire_timeout(Duration::from_secs(30))
        .connect_lazy(&url)
        .expect("invalid DATABASE_URL");
    let state = Arc::new(AppState { pool });
    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(8005);
    let listener = tokio::net::TcpListener::bind(SocketAddr::from(([0, 0, 0, 0], port)))
        .await
        .expect("failed to bind payments service");
    tracing::info!(port, "payments service listening");
    axum::serve(listener, app(state))
        .with_graceful_shutdown(shutdown())
        .await
        .expect("payments service failed");
}

async fn shutdown() {
    let _ = tokio::signal::ctrl_c().await;
}
