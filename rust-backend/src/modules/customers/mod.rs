use axum::{
    extract::{Path, Query, State},
    routing::get,
    Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Default, Deserialize)]
struct CustomerFilter {
    #[serde(default)]
    search: String,
}

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/", get(list).post(create))
        .route("/:id", axum::routing::put(update).delete(remove))
        .route("/feedback", axum::routing::post(feedback))
        .route("/:id/loyalty", axum::routing::post(loyalty))
}

async fn list(
    State(state): State<Arc<AppState>>,
    Query(filter): Query<CustomerFilter>,
) -> Result<Json<Vec<Value>>> {
    let rows = sqlx::query(
        r#"SELECT json_build_object(
                'id', id, 'name', name, 'phone', phone, 'email', email,
                'loyaltyPoints', "loyaltyPoints", 'createdAt', "createdAt") AS value
            FROM "Customer"
            WHERE "deletedAt" IS NULL AND ($1 = '' OR name ILIKE '%' || $1 || '%')
            ORDER BY name ASC LIMIT 200"#,
    )
    .bind(&filter.search)
    .fetch_all(&state.pool)
    .await
    .map_err(AppError::Db)?;
    Ok(Json(rows.into_iter().map(|row| row.get("value")).collect()))
}

fn string_field(body: &Value, key: &str) -> Option<String> {
    body.get(key).and_then(Value::as_str).map(str::to_string)
}

async fn create(
    State(state): State<Arc<AppState>>,
    Json(body): Json<Value>,
) -> Result<Json<Value>> {
    let id = Uuid::new_v4().to_string();
    let name = string_field(&body, "name").unwrap_or_default();
    if name.trim().is_empty() {
        return Err(AppError::BadRequest("Customer name is required.".to_string()));
    }
    let phone = string_field(&body, "phone");
    if let Some(value) = &phone {
        let duplicate: bool =
            sqlx::query_scalar(r#"SELECT EXISTS(SELECT 1 FROM "Customer" WHERE phone = $1)"#)
                .bind(value)
                .fetch_one(&state.pool)
                .await
                .map_err(AppError::Db)?;
        if duplicate {
            return Err(AppError::BadRequest(
                "A customer with that phone already exists.".to_string(),
            ));
        }
    }
    let email = string_field(&body, "email");
    sqlx::query(
        r#"INSERT INTO "Customer" (id, name, phone, email, "createdAt", "updatedAt")
           VALUES ($1, $2, $3, $4, NOW(), NOW())"#,
    )
    .bind(&id)
    .bind(&name)
    .bind(phone)
    .bind(email)
    .execute(&state.pool)
    .await
    .map_err(AppError::Db)?;
    Ok(Json(json!({ "id": id, "name": name })))
}

async fn update(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Result<Json<Value>> {
    sqlx::query(
        r#"UPDATE "Customer" SET name = COALESCE($1, name), phone = COALESCE($2, phone),
           "updatedAt" = NOW() WHERE id = $3"#,
    )
    .bind(string_field(&body, "name"))
    .bind(string_field(&body, "phone"))
    .bind(&id)
    .execute(&state.pool)
    .await
    .map_err(AppError::Db)?;
    Ok(Json(json!({ "id": id })))
}

async fn feedback(
    State(state): State<Arc<AppState>>,
    Json(body): Json<Value>,
) -> Result<Json<Value>> {
    let id = Uuid::new_v4().to_string();
    let customer_id = string_field(&body, "customerId");
    let rating = body.get("rating").and_then(Value::as_i64).unwrap_or(5) as i32;
    let comment = string_field(&body, "comment");
    sqlx::query(
        r#"INSERT INTO "Feedback" (id, "customerId", rating, comment) VALUES ($1, $2, $3, $4)"#,
    )
    .bind(&id)
    .bind(customer_id)
    .bind(rating)
    .bind(comment)
    .execute(&state.pool)
    .await
    .map_err(AppError::Db)?;
    Ok(Json(json!({ "id": id })))
}

async fn loyalty(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Result<Json<Value>> {
    let points = body.get("points").and_then(Value::as_f64).unwrap_or(0.0);
    let kind = string_field(&body, "type").unwrap_or_else(|| "REDEEM".to_string());
    let signed = if kind == "REDEEM" {
        -points.abs()
    } else {
        points.abs()
    };
    let mut tx = state.pool.begin().await.map_err(AppError::Db)?;
    sqlx::query(
        r#"INSERT INTO "LoyaltyTransaction" (id, "customerId", points, type)
           VALUES ($1, $2, $3, $4)"#,
    )
    .bind(Uuid::new_v4().to_string())
    .bind(&id)
    .bind(signed)
    .bind(kind)
    .execute(&mut *tx)
    .await
    .map_err(AppError::Db)?;
    sqlx::query(
        r#"UPDATE "Customer" SET "loyaltyPoints" = GREATEST("loyaltyPoints" + $1, 0), "updatedAt" = NOW()
           WHERE id = $2"#,
    )
    .bind(signed)
    .bind(&id)
    .execute(&mut *tx)
    .await
    .map_err(AppError::Db)?;
    tx.commit().await.map_err(AppError::Db)?;
    let row = sqlx::query(r#"SELECT "loyaltyPoints" FROM "Customer" WHERE id = $1"#)
        .bind(id)
        .fetch_one(&state.pool)
        .await
        .map_err(AppError::Db)?;
    Ok(Json(
        json!({ "loyaltyPoints": row.get::<f64, _>("loyaltyPoints") }),
    ))
}

async fn remove(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<axum::http::StatusCode> {
    let result = sqlx::query(r#"DELETE FROM "Customer" WHERE id = $1"#)
        .bind(&id)
        .execute(&state.pool)
        .await
        .map_err(AppError::Db)?;
    if result.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    Ok(axum::http::StatusCode::NO_CONTENT)
}
