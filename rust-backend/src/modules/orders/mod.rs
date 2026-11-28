use axum::{extract::State, routing::{get, post}, Json, Router};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Deserialize)]
struct CreateOrderItem { menu_item_id: String, quantity: i32 }

#[derive(Deserialize)]
struct CreateOrder { branch_id: String, items: Vec<CreateOrderItem>, #[serde(rename = "type")] type_: Option<String> }

#[derive(Serialize)]
struct OrderDto { id: String, order_number: String, status: String, total: String }

pub fn router() -> Router<Arc<AppState>> { Router::new().route("/", get(list).post(create)) }

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<OrderDto>>> {
    let rows = sqlx::query("SELECT id, orderNumber, status, total FROM \"Order\" WHERE deletedAt IS NULL ORDER BY createdAt DESC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| OrderDto { id: r.get("id"), order_number: r.get("orderNumber"), status: r.get("status"), total: r.get("total") }).collect();
    Ok(Json(items))
}

async fn create(State(state): State<Arc<AppState>>, Json(req): Json<CreateOrder>) -> Result<Json<OrderDto>> {
    let mut tx = state.pool.begin().await.map_err(AppError::Db)?;
    // generate order number
    let order_id = Uuid::new_v4().to_string();
    let order_number = format!("ORD-{}", Uuid::new_v4().simple());

    // calculate total
    let mut total: f64 = 0.0;
    for item in &req.items {
        let price: f64 = sqlx::query_scalar("SELECT price::float8 FROM \"MenuItem\" WHERE id = $1 AND deletedAt IS NULL")
            .bind(&item.menu_item_id)
            .fetch_one(&mut *tx).await.map_err(AppError::Db)?;
        total += price * item.quantity as f64;
    }
    let tax = total * 0.05;
    let grand = total + tax;

    sqlx::query("INSERT INTO \"Order\" (id, orderNumber, branchId, type, status, subtotal, tax, total, createdAt, updatedAt) VALUES ($1,$2,$3,$4,'PENDING',$5,$6,$7,NOW(),NOW())")
        .bind(&order_id).bind(&order_number).bind(&req.branch_id).bind(req.type_.as_deref().unwrap_or("DINE_IN"))
        .bind(total).bind(tax).bind(grand)
        .execute(&mut *tx).await.map_err(AppError::Db)?;

    for item in &req.items {
        let item_id = Uuid::new_v4().to_string();
        let price: f64 = sqlx::query_scalar("SELECT price::float8 FROM \"MenuItem\" WHERE id = $1")
            .bind(&item.menu_item_id).fetch_one(&mut *tx).await.map_err(AppError::Db)?;
        let line_total = price * item.quantity as f64;
        sqlx::query("INSERT INTO \"OrderItem\" (id, orderId, menuItemId, quantity, unitPrice, total, status, createdAt, updatedAt) VALUES ($1,$2,$3,$4,$5,$6,'PENDING',NOW(),NOW())")
            .bind(&item_id).bind(&order_id).bind(&item.menu_item_id).bind(item.quantity).bind(price).bind(line_total)
            .execute(&mut *tx).await.map_err(AppError::Db)?;
    }

    // kitchen ticket
    let ticket_id = Uuid::new_v4().to_string();
    sqlx::query("INSERT INTO \"KitchenTicket\" (id, orderId, station, status, createdAt) VALUES ($1,$2,'MAIN','NEW',NOW())")
        .bind(&ticket_id).bind(&order_id).execute(&mut *tx).await.map_err(AppError::Db)?;

    tx.commit().await.map_err(AppError::Db)?;
    let _ = state.tx.send(format!("order:new:{}", order_id));
    Ok(Json(OrderDto { id: order_id, order_number, status: "PENDING".to_string(), total: grand.to_string() }))
}