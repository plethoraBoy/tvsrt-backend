use axum::{extract::{State, Path, Json}, routing::{get, post, put, delete}, Json as AxumJson, Router};
use axum::http::StatusCode;
use bcrypt::hash;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Deserialize)]
struct CreateUser { email: String, name: String, password: String, role_id: String }

#[derive(Deserialize)]
struct UpdateUser { name: Option<String>, role_id: Option<String> }

#[derive(Serialize)]
struct UserDto { id: String, email: String, name: String, role_id: String }

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/", get(list).post(create))
        .route("/:id", put(update).delete(remove))
}

async fn list(State(state): State<Arc<AppState>>) -> Result<AxumJson<Vec<UserDto>>> {
    let rows = sqlx::query("SELECT id, email, name, roleId FROM \"User\" ORDER BY createdAt DESC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let users = rows.into_iter().map(|r| UserDto { id: r.get("id"), email: r.get("email"), name: r.get("name"), role_id: r.get("roleId") }).collect();
    Ok(AxumJson(users))
}

async fn create(State(state): State<Arc<AppState>>, Json(req): Json<CreateUser>) -> Result<AxumJson<UserDto>> {
    let id = Uuid::new_v4().to_string();
    let hash = hash(&req.password, 12).map_err(|_| AppError::Internal)?;
    sqlx::query("INSERT INTO \"User\" (id, email, name, passwordHash, roleId, active, createdAt, updatedAt) VALUES ($1,$2,$3,$4,$5,true,NOW(),NOW())")
        .bind(&id).bind(&req.email).bind(&req.name).bind(&hash).bind(&req.role_id)
        .execute(&state.pool).await.map_err(AppError::Db)?;
    Ok(AxumJson(UserDto { id, email: req.email, name: req.name, role_id: req.role_id }))
}

async fn update(State(state): State<Arc<AppState>>, Path(id): Path<String>, Json(req): Json<UpdateUser>) -> Result<AxumJson<UserDto>> {
    sqlx::query("UPDATE \"User\" SET name = COALESCE($1, name), roleId = COALESCE($2, roleId), updatedAt = NOW() WHERE id = $3")
        .bind(&req.name).bind(&req.role_id).bind(&id).execute(&state.pool).await.map_err(AppError::Db)?;
    let row = sqlx::query("SELECT id, email, name, roleId FROM \"User\" WHERE id = $1")
        .bind(&id).fetch_one(&state.pool).await.map_err(AppError::Db)?;
    Ok(AxumJson(UserDto { id: row.get("id"), email: row.get("email"), name: row.get("name"), role_id: row.get("roleId") }))
}

async fn remove(State(state): State<Arc<AppState>>, Path(id): Path<String>) -> Result<StatusCode> {
    sqlx::query("UPDATE \"User\" SET deletedAt = NOW() WHERE id = $1").bind(&id).execute(&state.pool).await.map_err(AppError::Db)?;
    Ok(StatusCode::NO_CONTENT)
}