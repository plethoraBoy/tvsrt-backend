use axum::{extract::State, routing::{get, post}, Json, Router};
use bcrypt::hash;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::sync::Arc;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Deserialize)]
struct CreateUser { email: String, name: String, password: String, role_id: String }

#[derive(Serialize)]
struct UserDto { id: String, email: String, name: String, role_id: String }

pub fn router() -> Router<Arc<AppState>> {
    Router::new().route("/", get(list).post(create))
}

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<UserDto>>> {
    let rows = sqlx::query("SELECT id, email, name, roleId FROM \"User\" ORDER BY createdAt DESC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let users = rows.into_iter().map(|r| UserDto { id: r.get("id"), email: r.get("email"), name: r.get("name"), role_id: r.get("roleId") }).collect();
    Ok(Json(users))
}

async fn create(State(state): State<Arc<AppState>>, Json(req): Json<CreateUser>) -> Result<Json<UserDto>> {
    let id = uuid::Uuid::new_v4().to_string();
    let hash = hash(&req.password, 12).map_err(|_| AppError::Internal)?;
    sqlx::query("INSERT INTO \"User\" (id, email, name, passwordHash, roleId, active, createdAt, updatedAt) VALUES ($1,$2,$3,$4,$5,true,NOW(),NOW())")
        .bind(&id).bind(&req.email).bind(&req.name).bind(&hash).bind(&req.role_id)
        .execute(&state.pool).await.map_err(AppError::Db)?;
    Ok(Json(UserDto { id, email: req.email, name: req.name, role_id: req.role_id }))
}