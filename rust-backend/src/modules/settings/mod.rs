use axum::{
    extract::{Extension, State},
    routing::get,
    Json, Router,
};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::{audit, AppState, CurrentUser};
use crate::errors::{AppError, Result};

#[derive(Deserialize)]
struct UpsertSetting {
    key: String,
    value: String,
}

#[derive(Serialize)]
struct SettingDto {
    key: String,
    value: String,
}

pub fn router() -> Router<Arc<AppState>> {
    Router::new().route("/", get(list).put(upsert))
}

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<SettingDto>>> {
    let rows = sqlx::query("SELECT key, value FROM \"Setting\" ORDER BY key ASC LIMIT 100")
        .fetch_all(&state.pool)
        .await
        .map_err(AppError::Db)?;
    let items = rows
        .into_iter()
        .map(|r| SettingDto {
            key: r.get("key"),
            value: r.get("value"),
        })
        .collect();
    Ok(Json(items))
}

async fn upsert(
    State(state): State<Arc<AppState>>,
    Extension(actor): Extension<CurrentUser>,
    Json(req): Json<UpsertSetting>,
) -> Result<Json<SettingDto>> {
    sqlx::query("INSERT INTO \"Setting\" (id, key, value) VALUES ($1,$2,$3) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value")
        .bind(Uuid::new_v4().to_string()).bind(&req.key).bind(&req.value)
        .execute(&state.pool).await.map_err(AppError::Db)?;
    audit::record(
        &state.pool,
        Some(&actor.0),
        "UPDATE",
        "Setting",
        Some(&req.key),
        None,
    )
    .await
    .map_err(AppError::Db)?;
    Ok(Json(SettingDto {
        key: req.key,
        value: req.value,
    }))
}
