use axum::{extract::State, routing::get, Json, Router};
use serde::Serialize;
use sqlx::Row;
use std::sync::Arc;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Serialize)]
struct UserDto {
    id: String,
    email: String,
    name: String,
    role_id: String,
}

pub fn router() -> Router<Arc<AppState>> {
    Router::new().route("/", get(list))
}

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<UserDto>>> {
    let rows = sqlx::query("SELECT id, email, name, roleId FROM \"User\" ORDER BY createdAt DESC LIMIT 100")
        .fetch_all(&state.pool)
        .await
        .map_err(AppError::Db)?;
    let users = rows
        .into_iter()
        .map(|r| UserDto {
            id: r.get("id"),
            email: r.get("email"),
            name: r.get("name"),
            role_id: r.get("roleId"),
        })
        .collect();
    Ok(Json(users))
}