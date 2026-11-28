use axum::{extract::{Path, State, Json}, http::HeaderMap, routing::{get, post, patch}, response::IntoResponse, Router};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Deserialize, Debug)]
struct CreateOrderItem { menu_item_id: String, quantity: i32 }

#[derive(Deserialize, Debug)]
struct CreateOrder { branch_id: String, items: Vec<CreateOrderItem>, #[serde(rename = "type")] type_: Option<String> }

#[derive(Serialize, Deserialize, Clone)]
struct OrderDto { id: String, order_number: String, status: String, total: String }

#[derive(Deserialize)]
struct StatusUpdate { status: String }

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/", get(list).post(create))
        .route("/:id", get(get_one))
        .route("/:id/status", patch(update_status))
        .route("/:id/cancel", post(cancel))
}

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<OrderDto>>> {
    let rows = sqlx::query("SELECT id, orderNumber, status, total FROM \"Order\" WHERE deletedAt IS NULL ORDER BY createdAt DESC LIMIT 100")
        .fetch_all(&state.pool).await.map_err(AppError::Db)?;
    let items = rows.into_iter().map(|r| OrderDto { id: r.get("id"), order_number: r.get("orderNumber"), status: r.get("status"), total: r.get("total") }).collect();
    Ok(Json(items))
}

async fn get_one(State(state): State<Arc<AppState>>, Path(id): Path<String>) -> Result<Json<OrderDto>> {
    let row = sqlx::query("SELECT id, orderNumber, status, total FROM \"Order\" WHERE id = $1 AND deletedAt IS NULL")
        .bind(&id).fetch_one(&state.pool).await.map_err(AppError::Db)?;
    Ok(Json(OrderDto { id: row.get("id"), order_number: row.get("orderNumber"), status: row.get("status"), total: row.get("total") }))
}

async fn create(State(state): State<Arc<AppState>>, headers: HeaderMap, Json(req): Json<CreateOrder>) -> Result<impl IntoResponse> {
    let idem_key = headers.get("Idempotency-Key").and_then(|h| h.to_str().ok()).map(|s| s.to_string());

    if let Some(key) = &idem_key {
        let existing = sqlx::query("SELECT response, status FROM \"IdempotencyKey\" WHERE scope = 'orders.create' AND key = $1")
            .bind(key).fetch_optional(&state.pool).await.map_err(AppError::Db)?;
        if let Some(row) = existing {
            let status: String = row.get("status");
            if status == "COMPLETED" {
                let resp: String = row.get("response");
                if let Ok(dto) = serde_json::from_str::<OrderDto>(&resp) {
                    return Ok((StatusCode::OK, Json(dto)).into_response());
                }
            }
            if status == "FAILED" {
                return Err(AppError::BadRequest("Idempotency-Key request previously failed; retry with a new key".to_string()));
            }
        }
        let payload_hash = format!("{:?}", req);
        sqlx::query("INSERT INTO \"IdempotencyKey\" (scope, key, requestHash, status, expiresAt) VALUES ('orders.create', $1, $2, 'PENDING', NOW() + INTERVAL '24 hours') ON CONFLICT DO NOTHING")
            .bind(key).bind(payload_hash).execute(&state.pool).await.map_err(AppError::Db)?;
    }

    let mut tx = state.pool.begin().await.map_err(AppError::Db)?;
    let order_id = Uuid::new_v4().to_string();
    let order_number = format!("ORD-{}", Uuid::new_v4().simple());

    let mut total: f64 = 0.0;
    for item in &req.items {
        let price: f64 = sqlx::query_scalar("SELECT price::float8 FROM \"MenuItem\" WHERE id = $1 AND deletedAt IS NULL")
            .bind(&item.menu_item_id).fetch_one(&mut *tx).await.map_err(AppError::Db)?;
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

        // deduct recipe ingredients
        let recipes = sqlx::query("SELECT ingredientId, quantity FROM \"RecipeItem\" ri JOIN \"Recipe\" r ON r.id = ri.recipeId WHERE r.menuItemId = $1")
            .bind(&item.menu_item_id).fetch_all(&mut *tx).await.map_err(AppError::Db)?;
        for recipe in recipes {
            let ing_id: String = recipe.get("ingredientId");
            let rqty: f64 = recipe.get("quantity");
            let total_qty = rqty * item.quantity as f64;
            sqlx::query("UPDATE \"Inventory\" SET quantity = quantity - $1, updatedAt = NOW() WHERE ingredientId = $2")
                .bind(total_qty).bind(&ing_id).execute(&mut *tx).await.map_err(AppError::Db)?;
        }
    }

    let ticket_id = Uuid::new_v4().to_string();
    sqlx::query("INSERT INTO \"KitchenTicket\" (id, orderId, station, status, createdAt) VALUES ($1,$2,'MAIN','NEW',NOW())")
        .bind(&ticket_id).bind(&order_id).execute(&mut *tx).await.map_err(AppError::Db)?;

    tx.commit().await.map_err(AppError::Db)?;

    let dto = OrderDto { id: order_id.clone(), order_number: order_number.clone(), status: "PENDING".to_string(), total: grand.to_string() };

    if let Some(key) = &idem_key {
        let resp_json = serde_json::to_string(&dto).unwrap_or_default();
        sqlx::query("UPDATE \"IdempotencyKey\" SET status = 'COMPLETED', response = $1 WHERE scope = 'orders.create' AND key = $2")
            .bind(&resp_json).bind(key).execute(&state.pool).await.map_err(AppError::Db)?;
    }

    let _ = state.tx.send(format!("order:new:{}", order_id));
    Ok((StatusCode::CREATED, Json(dto)).into_response())
}

async fn update_status(State(state): State<Arc<AppState>>, Path(id): Path<String>, Json(req): Json<StatusUpdate>) -> Result<Json<OrderDto>> {
    sqlx::query("UPDATE \"Order\" SET status = $1, updatedAt = NOW() WHERE id = $2 AND deletedAt IS NULL")
        .bind(&req.status).bind(&id).execute(&state.pool).await.map_err(AppError::Db)?;
    let row = sqlx::query("SELECT id, orderNumber, status, total FROM \"Order\" WHERE id = $1")
        .bind(&id).fetch_one(&state.pool).await.map_err(AppError::Db)?;
    let _ = state.tx.send(format!("order:updated:{}", id));
    Ok(Json(OrderDto { id: row.get("id"), order_number: row.get("orderNumber"), status: row.get("status"), total: row.get("total") }))
}

async fn cancel(State(state): State<Arc<AppState>>, Path(id): Path<String>) -> Result<Json<OrderDto>> {
    let mut tx = state.pool.begin().await.map_err(AppError::Db)?;
    // reverse stock for recipe ingredients
    let items = sqlx::query("SELECT menuItemId, quantity FROM \"OrderItem\" WHERE orderId = $1")
        .bind(&id).fetch_all(&mut *tx).await.map_err(AppError::Db)?;
    for item in items {
        let menu_item_id: String = item.get("menuItemId");
        let qty: i32 = item.get("quantity");
        let recipes = sqlx::query("SELECT ingredientId, quantity FROM \"RecipeItem\" ri JOIN \"Recipe\" r ON r.id = ri.recipeId WHERE r.menuItemId = $1")
            .bind(&menu_item_id).fetch_all(&mut *tx).await.map_err(AppError::Db)?;
        for recipe in recipes {
            let ing_id: String = recipe.get("ingredientId");
            let rqty: f64 = recipe.get("quantity");
            let total = rqty * qty as f64;
            sqlx::query("UPDATE \"Inventory\" SET quantity = quantity + $1, updatedAt = NOW() WHERE ingredientId = $2")
                .bind(total).bind(&ing_id).execute(&mut *tx).await.map_err(AppError::Db)?;
        }
    }
    sqlx::query("UPDATE \"Order\" SET status = 'CANCELLED', updatedAt = NOW() WHERE id = $1 AND deletedAt IS NULL")
        .bind(&id).execute(&mut *tx).await.map_err(AppError::Db)?;
    tx.commit().await.map_err(AppError::Db)?;
    let row = sqlx::query("SELECT id, orderNumber, status, total FROM \"Order\" WHERE id = $1")
        .bind(&id).fetch_one(&state.pool).await.map_err(AppError::Db)?;
    let _ = state.tx.send(format!("order:cancelled:{}", id));
    Ok(Json(OrderDto { id: row.get("id"), order_number: row.get("orderNumber"), status: row.get("status"), total: row.get("total") }))
}