use axum::{extract::{State, Path, Json}, routing::{get, put}, Json as AxumJson, Router};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Deserialize)]
struct CreateStation { name: String, code: Option<String> }

#[derive(Deserialize)]
struct UpdateStation { name: Option<String> }

#[derive(Serialize)]
struct StationDto { id: String, name: String }

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/", get(list).post(create))
        .route("/:id", put(update).delete(remove))
}

async fn list(State(state): State<Arc<AppState>>) -> Result<AxumJson<Vec<StationDto>>> {
    let rows = sqlx::query("SELECT id, name FROM \"KitchenStation\" ORDER BY name ASC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| StationDto { id: r.get("id"), name: r.get("name") }).collect();
    Ok(AxumJson(items))
}

async fn create(State(state): State<Arc<AppState>>, Json(req): Json<CreateStation>) -> Result<AxumJson<StationDto>> {
    let id = Uuid::new_v4().to_string();
    let code = req.code.as_deref().map(str::trim).filter(|value| !value.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| format!("ST-{}", id[..8].to_ascii_uppercase()));
    sqlx::query("INSERT INTO \"KitchenStation\" (id, name, code, \"createdAt\", \"updatedAt\") VALUES ($1,$2,$3,NOW(),NOW())")
        .bind(&id).bind(&req.name).bind(&code).execute(&state.pool).await.map_err(AppError::Db)?;
    Ok(AxumJson(StationDto { id, name: req.name }))
}

async fn update(State(state): State<Arc<AppState>>, Path(id): Path<String>, Json(req): Json<UpdateStation>) -> Result<AxumJson<StationDto>> {
    sqlx::query("UPDATE \"KitchenStation\" SET name = COALESCE($1, name), \"updatedAt\" = NOW() WHERE id = $2")
        .bind(&req.name).bind(&id).execute(&state.pool).await.map_err(AppError::Db)?;
    let row = sqlx::query("SELECT id, name FROM \"KitchenStation\" WHERE id = $1").bind(&id).fetch_one(&state.pool).await.map_err(AppError::Db)?;
    Ok(AxumJson(StationDto { id: row.get("id"), name: row.get("name") }))
}

async fn remove(State(state): State<Arc<AppState>>, Path(id): Path<String>) -> Result<StatusCode> {
    sqlx::query("DELETE FROM \"KitchenStation\" WHERE id = $1").bind(&id).execute(&state.pool).await.map_err(AppError::Db)?;
    Ok(StatusCode::NO_CONTENT)
}