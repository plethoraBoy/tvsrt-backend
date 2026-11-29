use axum::{
    extract::{Path, State},
    routing::get,
    Json, Router,
};
use bcrypt::hash;
use serde_json::{json, Value};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::AppState;
use crate::errors::{AppError, Result};

const USER_JSON: &str = r#"json_build_object(
    'id', u.id, 'email', u.email, 'name', u.name, 'username', u.username,
    'roleId', u."roleId", 'branchId', u."branchId", 'active', u.active,
    'monthlySalary', u."monthlySalary", 'createdAt', u."createdAt",
    'role', CASE WHEN r.id IS NULL THEN NULL ELSE json_build_object('id', r.id, 'name', r.name) END,
    'branch', CASE WHEN b.id IS NULL THEN NULL ELSE json_build_object('id', b.id, 'name', b.name) END
)"#;

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/", get(list).post(create))
        .route("/roles", get(roles))
        .route("/attendance", get(attendance))
        .route("/shifts", get(shifts))
        .route("/:id", axum::routing::put(update).delete(remove))
}

async fn roles(State(state): State<Arc<AppState>>) -> Result<Json<Vec<Value>>> {
    let rows = sqlx::query(
        r#"SELECT json_build_object('id', id, 'name', name, 'description', description) AS value
           FROM "Role" ORDER BY name"#,
    )
    .fetch_all(&state.pool)
    .await
    .map_err(AppError::Db)?;
    Ok(Json(rows.into_iter().map(|row| row.get("value")).collect()))
}

async fn attendance(State(state): State<Arc<AppState>>) -> Result<Json<Vec<Value>>> {
    let rows = sqlx::query(
        r#"SELECT row_to_json(t) AS value FROM (
                SELECT id, "userId", "clockIn", "clockOut", date FROM "Attendance"
                ORDER BY date DESC NULLS LAST LIMIT 200) t"#,
    )
    .fetch_all(&state.pool)
    .await
    .map_err(AppError::Db)?;
    Ok(Json(rows.into_iter().map(|row| row.get("value")).collect()))
}

async fn shifts(State(state): State<Arc<AppState>>) -> Result<Json<Vec<Value>>> {
    let rows = sqlx::query(
        r#"SELECT row_to_json(t) AS value FROM (
                SELECT id, "userId", "branchId", "startTime", "endTime", status, "createdAt"
                FROM "Shift" ORDER BY "createdAt" DESC NULLS LAST LIMIT 200) t"#,
    )
    .fetch_all(&state.pool)
    .await
    .map_err(AppError::Db)?;
    Ok(Json(rows.into_iter().map(|row| row.get("value")).collect()))
}

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<Value>>> {
    let sql = format!(
        r#"SELECT {USER_JSON} AS value FROM "User" u
           LEFT JOIN "Role" r ON r.id = u."roleId"
           LEFT JOIN "Branch" b ON b.id = u."branchId"
           WHERE u."deletedAt" IS NULL ORDER BY u."createdAt" DESC LIMIT 200"#
    );
    let rows = sqlx::query(&sql)
        .fetch_all(&state.pool)
        .await
        .map_err(AppError::Db)?;
    Ok(Json(rows.into_iter().map(|row| row.get("value")).collect()))
}

fn string_field(body: &Value, key: &str) -> Option<String> {
    body.get(key).and_then(Value::as_str).map(str::to_string)
}

async fn create(State(state): State<Arc<AppState>>, Json(body): Json<Value>) -> Result<Json<Value>> {
    let id = Uuid::new_v4().to_string();
    let email = string_field(&body, "email").unwrap_or_default();
    let name = string_field(&body, "name").unwrap_or_default();
    let password = string_field(&body, "password").unwrap_or_default();
    let role_id = string_field(&body, "roleId")
        .or_else(|| string_field(&body, "role_id"))
        .unwrap_or_else(|| "role-cashier".to_string());
    let branch_id = string_field(&body, "branchId").or_else(|| string_field(&body, "branch_id"));
    let password_hash = hash(&password, 12).map_err(|_| AppError::Internal)?;
    sqlx::query(
        r#"INSERT INTO "User" (id, email, name, "passwordHash", "roleId", "branchId", active, "createdAt", "updatedAt")
           VALUES ($1, $2, $3, $4, $5, $6, true, NOW(), NOW())"#,
    )
    .bind(&id)
    .bind(&email)
    .bind(&name)
    .bind(password_hash)
    .bind(role_id)
    .bind(branch_id)
    .execute(&state.pool)
    .await
    .map_err(AppError::Db)?;
    Ok(Json(json!({ "id": id, "email": email, "name": name })))
}

async fn update(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Result<Json<Value>> {
    sqlx::query(
        r#"UPDATE "User" SET name = COALESCE($1, name), "roleId" = COALESCE($2, "roleId"),
           "branchId" = COALESCE($3, "branchId"), active = COALESCE($4, active), "updatedAt" = NOW()
           WHERE id = $5"#,
    )
    .bind(string_field(&body, "name"))
    .bind(string_field(&body, "roleId").or_else(|| string_field(&body, "role_id")))
    .bind(string_field(&body, "branchId").or_else(|| string_field(&body, "branch_id")))
    .bind(body.get("active").and_then(Value::as_bool))
    .bind(&id)
    .execute(&state.pool)
    .await
    .map_err(AppError::Db)?;
    Ok(Json(json!({ "id": id })))
}

async fn remove(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<axum::http::StatusCode> {
    sqlx::query(r#"UPDATE "User" SET "deletedAt" = NOW() WHERE id = $1"#)
        .bind(id)
        .execute(&state.pool)
        .await
        .map_err(AppError::Db)?;
    Ok(axum::http::StatusCode::NO_CONTENT)
}
