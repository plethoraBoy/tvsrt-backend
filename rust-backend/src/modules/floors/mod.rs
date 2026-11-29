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

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/", get(list).post(create))
        .route("/merge-groups", get(merge_groups))
        .route("/:id", axum::routing::put(update).delete(remove))
}

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<Value>>> {
    let rows = sqlx::query(
        r#"SELECT json_build_object(
                'id', f.id, 'branchId', f."branchId", 'name', f.name, 'sortOrder', f."sortOrder",
                'tables', (SELECT COALESCE(json_agg(row_to_json(dt)), '[]'::json)
                    FROM "DiningTable" dt WHERE dt."floorId" = f.id)
            ) AS value
            FROM "Floor" f ORDER BY f."sortOrder", f.name"#,
    )
    .fetch_all(&state.pool)
    .await
    .map_err(AppError::Db)?;
    Ok(Json(rows.into_iter().map(|row| row.get("value")).collect()))
}

async fn merge_groups(State(state): State<Arc<AppState>>) -> Result<Json<Vec<Value>>> {
    let rows = sqlx::query(r#"SELECT row_to_json(t) AS value FROM (SELECT * FROM "TableMergeGroup") t"#)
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
    let name = field(&body, "name").unwrap_or_default();
    sqlx::query(
        r#"INSERT INTO "Floor" (id, "branchId", name, "createdAt", "updatedAt")
           VALUES ($1, $2, $3, NOW(), NOW())"#,
    )
    .bind(&id)
    .bind(field(&body, "branchId"))
    .bind(&name)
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
        r#"UPDATE "Floor" SET name = COALESCE($1, name), "updatedAt" = NOW() WHERE id = $2"#,
    )
    .bind(field(&body, "name"))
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
    sqlx::query(r#"DELETE FROM "Floor" WHERE id = $1"#)
        .bind(id)
        .execute(&state.pool)
        .await
        .map_err(AppError::Db)?;
    Ok(axum::http::StatusCode::NO_CONTENT)
}
