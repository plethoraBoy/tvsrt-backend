use axum::{extract::State, routing::{get, post}, Json, Router};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Deserialize)]
struct CreateReservation { customer_name: Option<String>, status: Option<String> }

#[derive(Serialize)]
struct ReservationDto { id: String, customer_name: Option<String>, status: String }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/", get(list).post(create)) }

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<ReservationDto>>> {
    let rows = sqlx::query("SELECT id, customerName, status FROM \"Reservation\" ORDER BY createdAt DESC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| ReservationDto { id: r.get("id"), customer_name: r.try_get("customerName").ok(), status: r.get("status") }).collect();
    Ok(Json(items))
}

async fn create(State(state): State<Arc<AppState>>, Json(req): Json<CreateReservation>) -> Result<Json<ReservationDto>> {
    let id = Uuid::new_v4().to_string();
    let status = req.status.unwrap_or_else(|| "PENDING".to_string());
    sqlx::query("INSERT INTO \"Reservation\" (id, customerName, status, createdAt, updatedAt) VALUES ($1,$2,$3,NOW(),NOW())")
        .bind(&id).bind(&req.customer_name).bind(&status).execute(&state.pool).await.map_err(AppError::Db)?;
    Ok(Json(ReservationDto { id, customer_name: req.customer_name, status }))
}