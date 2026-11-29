use axum::{
    extract::{Path, State},
    routing::get,
    Json, Router,
};
use serde_json::{json, Value};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::AppState;
use crate::errors::{AppError, Result};

const FIELDS: &str = r#"SELECT id, name, "parentId", "createdAt" FROM "MenuCategory""#;

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/", get(list).post(create))
        .route("/:id", axum::routing::put(update).delete(remove))
}

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<Value>>> {
    let sql = format!(
        r#"SELECT json_build_object('id', id, 'name', name, 'parentId', "parentId", 'createdAt', "createdAt") AS value
           FROM ({FIELDS} WHERE "deletedAt" IS NULL ORDER BY name ASC LIMIT 200) categories"#
    );
    let rows = sqlx::query(&sql)
        .fetch_all(&state.pool)
        .await
        .map_err(AppError::Db)?;
    Ok(Json(rows.into_iter().map(|row| row.get("value")).collect()))
}

async fn create(
    State(state): State<Arc<AppState>>,
    Json(body): Json<Value>,
) -> Result<Json<Value>> {
    let id = Uuid::new_v4().to_string();
    let name = body.get("name").and_then(Value::as_str).unwrap_or("").to_string();
    let parent_id = body.get("parentId").and_then(Value::as_str).map(str::to_string);
    sqlx::query(
        r#"INSERT INTO "MenuCategory" (id, name, "parentId", active, "createdAt", "updatedAt")
           VALUES ($1, $2, $3, true, NOW(), NOW())"#,
    )
    .bind(&id)
    .bind(&name)
    .bind(parent_id)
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
    let name = body.get("name").and_then(Value::as_str).map(str::to_string);
    let parent_id = body.get("parentId").and_then(Value::as_str).map(str::to_string);
    sqlx::query(
        r#"UPDATE "MenuCategory" SET name = COALESCE($1, name),
           "parentId" = COALESCE($2, "parentId"), "updatedAt" = NOW() WHERE id = $3"#,
    )
    .bind(name)
    .bind(parent_id)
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
    sqlx::query(r#"UPDATE "MenuCategory" SET "deletedAt" = NOW() WHERE id = $1"#)
        .bind(id)
        .execute(&state.pool)
        .await
        .map_err(AppError::Db)?;
    Ok(axum::http::StatusCode::NO_CONTENT)
}
