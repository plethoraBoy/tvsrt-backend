use axum::{extract::State, routing::{get, post}, Json, Router};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Deserialize)]
struct CreateAudit { action: String, entity: String }

#[derive(Serialize)]
struct AuditDto { id: String, action: String, entity: String }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/", get(list).post(create)) }

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<AuditDto>>> {
    let rows = sqlx::query("SELECT id, action, entity FROM \"AuditLog\" ORDER BY createdAt DESC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| AuditDto { id: r.get("id"), action: r.get("action"), entity: r.get("entity") }).collect();
    Ok(Json(items))
}

async fn create(State(state): State<Arc<AppState>>, Json(req): Json<CreateAudit>) -> Result<Json<AuditDto>> {
    let id = Uuid::new_v4().to_string();
    sqlx::query("INSERT INTO \"AuditLog\" (id, action, entity, createdAt) VALUES ($1,$2,$3,NOW())")
        .bind(&id).bind(&req.action).bind(&req.entity).execute(&state.pool).await.map_err(AppError::Db)?;
    Ok(Json(AuditDto { id, action: req.action, entity: req.entity }))
}