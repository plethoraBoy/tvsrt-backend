use axum::{extract::State, routing::get, Json, Router};
use serde_json::{json, Value};
use sqlx::Row;
use std::sync::Arc;

use crate::common::AppState;
use crate::errors::{AppError, Result};

pub fn router() -> Router<Arc<AppState>> {
    Router::new().route("/config", get(config).put(update))
}

async fn config(State(state): State<Arc<AppState>>) -> Result<Json<Value>> {
    let row = sqlx::query(
        r#"SELECT "earnRate"::float8, "redeemRate"::float8, "minRedeemPoints", "expiryDays", active
           FROM "LoyaltyConfig" WHERE id = 'loyalty-default'"#,
    )
    .fetch_optional(&state.pool)
    .await
    .map_err(AppError::Db)?
    .ok_or(AppError::NotFound)?;
    Ok(Json(json!({
        "earnRate": row.get::<f64, _>("earnRate"),
        "redeemRate": row.get::<f64, _>("redeemRate"),
        "minRedeemPoints": row.get::<i32, _>("minRedeemPoints"),
        "expiryDays": row.get::<i32, _>("expiryDays"),
        "active": row.get::<bool, _>("active"),
    })))
}

async fn update(
    State(state): State<Arc<AppState>>,
    Json(body): Json<Value>,
) -> Result<Json<Value>> {
    let get_f64 = |key: &str| -> f64 {
        body.get(key).and_then(Value::as_f64).unwrap_or(match key {
            "earnRate" => 1.0,
            "redeemRate" => 1.0,
            _ => 0.0,
        })
    };
    let get_i32 = |key: &str, default: i32| -> i32 {
        body.get(key)
            .and_then(Value::as_i64)
            .unwrap_or(default as i64) as i32
    };
    let active = body.get("active").and_then(Value::as_bool).unwrap_or(true);
    sqlx::query(
        r#"UPDATE "LoyaltyConfig" SET "earnRate" = $1, "redeemRate" = $2,
           "minRedeemPoints" = $3, "expiryDays" = $4, active = $5, "updatedAt" = NOW()
           WHERE id = 'loyalty-default'"#,
    )
    .bind(get_f64("earnRate"))
    .bind(get_f64("redeemRate"))
    .bind(get_i32("minRedeemPoints", 100))
    .bind(get_i32("expiryDays", 365))
    .bind(active)
    .execute(&state.pool)
    .await
    .map_err(AppError::Db)?;
    config(State(state)).await
}
