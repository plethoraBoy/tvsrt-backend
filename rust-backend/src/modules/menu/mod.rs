use axum::{extract::State, routing::get, Json, Router};
use serde::Serialize;
use sqlx::Row;
use std::sync::Arc;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Serialize)]
struct CategoryDto {
    id: String,
    name: String,
    parent_id: Option<String>,
}

pub fn router() -> Router<Arc<AppState>> {
    Router::new().route("/categories", get(list_categories))
}

async fn list_categories(State(state): State<Arc<AppState>>) -> Result<Json<Vec<CategoryDto>>> {
    let rows = sqlx::query("SELECT id, name, \"parentId\" FROM \"MenuCategory\" WHERE \"deletedAt\" IS NULL ORDER BY name ASC")
        .fetch_all(&state.pool)
        .await
        .map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| CategoryDto {
        id: r.get("id"),
        name: r.get("name"),
        parent_id: r.try_get("parentId").ok(),
    }).collect();
    Ok(Json(items))
}