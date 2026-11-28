use axum::{extract::State, routing::{get, put}, Json, Router};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::sync::Arc;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Deserialize)]
struct UpsertSetting { key: String, value: String }

#[derive(Serialize)]
struct SettingDto { key: String, value: String }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/", get(list).put(upsert)) }

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<SettingDto>>> {
    let rows = sqlx::query("SELECT key, value FROM \"Setting\" ORDER BY key ASC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| SettingDto { key: r.get("key"), value: r.get("value") }).collect();
    Ok(Json(items))
}

async fn upsert(State(state): State<Arc<AppState>>, Json(req): Json<UpsertSetting>) -> Result<Json<SettingDto>> {
    sqlx::query("INSERT INTO \"Setting\" (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value")
        .bind(&req.key).bind(&req.value).execute(&state.pool).await.map_err(AppError::Db)?;
    Ok(Json(SettingDto { key: req.key, value: req.value }))
}