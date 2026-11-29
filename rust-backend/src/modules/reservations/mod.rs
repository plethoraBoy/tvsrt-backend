use axum::{
    extract::{Path, State},
    routing::get,
    Json, Router,
};
use serde_json::Value;
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::AppState;
use crate::errors::{AppError, Result};

const RESERVATION_JSON: &str = r#"json_build_object(
    'id', r.id, 'customerName', r."customerName", 'phone', r.phone,
    'partySize', r."partySize", 'time', r.time, 'tableId', r."tableId",
    'status', r.status, 'notes', r.notes, 'createdAt', r."createdAt",
    'table', (SELECT json_build_object('number', dt.number) FROM "DiningTable" dt WHERE dt.id = r."tableId")
)"#;

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/", get(list).post(create))
        .route("/:id", axum::routing::put(update).delete(remove))
}

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<Value>>> {
    let sql = format!(
        r#"SELECT {RESERVATION_JSON} AS value FROM "Reservation" r
           ORDER BY r.time DESC NULLS LAST LIMIT 200"#
    );
    let rows = sqlx::query(&sql)
        .fetch_all(&state.pool)
        .await
        .map_err(AppError::Db)?;
    Ok(Json(rows.into_iter().map(|row| row.get("value")).collect()))
}

fn field(body: &Value, key: &str) -> Option<String> {
    body.get(key).and_then(Value::as_str).map(str::to_string)
}

async fn create(State(state): State<Arc<AppState>>, Json(body): Json<Value>) -> Result<Json<Value>> {
    let id = Uuid::new_v4().to_string();
    let status = field(&body, "status").unwrap_or_else(|| "PENDING".to_string());
    let party_size = body
        .get("partySize")
        .and_then(Value::as_i64)
        .unwrap_or(2) as i32;
    sqlx::query(
        r#"INSERT INTO "Reservation" (id, "customerName", phone, "partySize", time, "tableId", notes, status, "createdAt", "updatedAt")
           VALUES ($1,$2,$3,$4,COALESCE(NULLIF($5,'')::timestamptz, NOW()),$6,$7,$8,NOW(),NOW())"#,
    )
    .bind(&id)
    .bind(field(&body, "customerName"))
    .bind(field(&body, "phone"))
    .bind(party_size)
    .bind(field(&body, "time").unwrap_or_default())
    .bind(field(&body, "tableId"))
    .bind(field(&body, "notes"))
    .bind(status)
    .execute(&state.pool)
    .await
    .map_err(AppError::Db)?;
    Ok(Json(serde_json::json!({ "id": id })))
}

async fn update(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Result<Json<Value>> {
    sqlx::query(
        r#"UPDATE "Reservation" SET "customerName" = COALESCE($1, "customerName"),
           phone = COALESCE($2, phone), "partySize" = COALESCE($3, "partySize"),
           "tableId" = COALESCE($4, "tableId"), notes = COALESCE($5, notes),
           status = COALESCE($6, status), "updatedAt" = NOW() WHERE id = $7"#,
    )
    .bind(field(&body, "customerName"))
    .bind(field(&body, "phone"))
    .bind(body.get("partySize").and_then(Value::as_i64).map(|v| v as i32))
    .bind(field(&body, "tableId"))
    .bind(field(&body, "notes"))
    .bind(field(&body, "status"))
    .bind(&id)
    .execute(&state.pool)
    .await
    .map_err(AppError::Db)?;
    Ok(Json(serde_json::json!({ "id": id })))
}

async fn remove(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<axum::http::StatusCode> {
    sqlx::query(r#"DELETE FROM "Reservation" WHERE id = $1"#)
        .bind(id)
        .execute(&state.pool)
        .await
        .map_err(AppError::Db)?;
    Ok(axum::http::StatusCode::NO_CONTENT)
}
