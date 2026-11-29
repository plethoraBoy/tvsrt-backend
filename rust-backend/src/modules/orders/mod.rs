use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    routing::{get, patch, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Deserialize)]
struct OrderFilters {
    #[serde(default)]
    branch_id: String,
    #[serde(default)]
    status: String,
    #[serde(default)]
    table_ids: String,
}

#[derive(Deserialize)]
struct CreateOrder {
    #[serde(alias = "branch_id")]
    branch_id: String,
    items: Vec<CreateOrderItem>,
    #[serde(rename = "type", default)]
    type_: Option<String>,
}

#[derive(Debug, Deserialize)]
struct CreateOrderItem {
    #[serde(alias = "menu_item_id")]
    menu_item_id: String,
    quantity: i32,
}

const ORDER_JSON: &str = r#"json_build_object(
    'id', o.id, 'orderNumber', o."orderNumber", 'type', o.type, 'status', o.status,
    'subtotal', o.subtotal, 'tax', o.tax, 'total', o.total, 'createdAt', o."createdAt",
    'table', (SELECT json_build_object('number', dt.number) FROM "DiningTable" dt WHERE dt.id = o."tableId"),
    'items', (SELECT COALESCE(json_agg(json_build_object(
        'id', oi.id, 'quantity', oi.quantity, 'total', oi.total,
        'status', oi.status, 'menuItemId', oi."menuItemId",
        'menuItem', json_build_object('name', mi.name))), '[]'::json)
        FROM "OrderItem" oi LEFT JOIN "MenuItem" mi ON mi.id = oi."menuItemId"
        WHERE oi."orderId" = o.id),
    'invoice', (SELECT row_to_json(inv) FROM "Invoice" inv WHERE inv."orderId" = o.id LIMIT 1),
    'payments', (SELECT COALESCE(json_agg(row_to_json(p)), '[]'::json) FROM "Payment" p WHERE p."orderId" = o.id)
)"#;

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/", get(list).post(create))
        .route("/by-tables", get(by_tables))
        .route("/:id", get(get_one))
        .route("/:id/status", patch(update_status))
        .route("/:id/cancel", post(cancel))
}

async fn list(
    State(state): State<Arc<AppState>>,
    Query(filters): Query<OrderFilters>,
) -> Result<Json<Vec<Value>>> {
    let sql = format!(
        r#"SELECT {ORDER_JSON} AS value FROM "Order" o
           WHERE o."deletedAt" IS NULL
             AND ($1 = '' OR o."branchId" = $1)
             AND ($2 = '' OR o.status = $2)
           ORDER BY o."createdAt" DESC LIMIT 200"#
    );
    let rows = sqlx::query(&sql)
        .bind(&filters.branch_id)
        .bind(&filters.status)
        .fetch_all(&state.pool)
        .await
        .map_err(AppError::Db)?;
    Ok(Json(rows.into_iter().map(|row| row.get("value")).collect()))
}

async fn by_tables(
    State(state): State<Arc<AppState>>,
    Query(filters): Query<OrderFilters>,
) -> Result<Json<Vec<Value>>> {
    let ids: Vec<String> = filters
        .table_ids
        .split(',')
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
        .collect();
    let mut statement = sqlx::query(
        r#"SELECT json_build_object(
                'id', o.id, 'orderNumber', o."orderNumber", 'status', o.status,
                'type', o.type, 'total', o.total, 'tableId', o."tableId",
                'createdAt', o."createdAt",
                'itemCount', (SELECT COUNT(*) FROM "OrderItem" oi WHERE oi."orderId" = o.id)
            ) AS value
            FROM "Order" o
            WHERE o."deletedAt" IS NULL AND o."tableId" = ANY($1)
            ORDER BY o."createdAt" DESC LIMIT 200"#,
    );
    statement = statement.bind(&ids);
    let rows = statement
        .fetch_all(&state.pool)
        .await
        .map_err(AppError::Db)?;
    Ok(Json(rows.into_iter().map(|row| row.get("value")).collect()))
}

async fn get_one(State(state): State<Arc<AppState>>, Path(id): Path<String>) -> Result<Json<Value>> {
    let sql = format!(
        r#"SELECT {ORDER_JSON} AS value FROM "Order" o WHERE o.id = $1 AND o."deletedAt" IS NULL"#
    );
    let row = sqlx::query(&sql)
        .bind(id)
        .fetch_optional(&state.pool)
        .await
        .map_err(AppError::Db)?
        .ok_or(AppError::NotFound)?;
    Ok(Json(row.get("value")))
}

async fn create(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(req): Json<CreateOrder>,
) -> Result<(StatusCode, Json<Value>)> {
    let idem_key = headers
        .get("Idempotency-Key")
        .and_then(|value| value.to_str().ok())
        .map(str::to_string);
    if let Some(key) = &idem_key {
        let cached: Option<String> = sqlx::query_scalar(
            r#"SELECT response FROM "IdempotencyKey"
               WHERE scope = 'orders.create' AND key = $1 AND status = 'COMPLETED'"#,
        )
        .bind(key)
        .fetch_optional(&state.pool)
        .await
        .map_err(AppError::Db)?;
        if let Some(response) = cached {
            if let Ok(value) = serde_json::from_str::<Value>(&response) {
                return Ok((StatusCode::OK, Json(value)));
            }
        }
        sqlx::query(
            r#"INSERT INTO "IdempotencyKey" (scope, key, "requestHash", status, "expiresAt")
               VALUES ('orders.create', $1, $2, 'PENDING', NOW() + INTERVAL '24 hours')
               ON CONFLICT DO NOTHING"#,
        )
        .bind(key)
        .bind(format!("{:?}", req.items))
        .execute(&state.pool)
        .await
        .map_err(AppError::Db)?;
    }

    let mut tx = state.pool.begin().await.map_err(AppError::Db)?;
    let order_id = Uuid::new_v4().to_string();
    let order_number = format!("ORD-{}", Uuid::new_v4().simple());

    let mut subtotal = 0.0f64;
    for item in &req.items {
        let price: f64 = sqlx::query_scalar(
            r#"SELECT price::float8 FROM "MenuItem" WHERE id = $1 AND "deletedAt" IS NULL"#,
        )
        .bind(&item.menu_item_id)
        .fetch_one(&mut *tx)
        .await
        .map_err(AppError::Db)?;
        subtotal += price * item.quantity as f64;
    }
    let tax = subtotal * 0.05;
    let total = subtotal + tax;

    sqlx::query(
        r#"INSERT INTO "Order" (id, "orderNumber", "branchId", type, status, subtotal, tax, total, "createdAt", "updatedAt")
           VALUES ($1,$2,$3,$4,'PENDING',$5,$6,$7,NOW(),NOW())"#,
    )
    .bind(&order_id)
    .bind(&order_number)
    .bind(&req.branch_id)
    .bind(req.type_.as_deref().unwrap_or("DINE_IN"))
    .bind(subtotal)
    .bind(tax)
    .bind(total)
    .execute(&mut *tx)
    .await
    .map_err(AppError::Db)?;

    for item in &req.items {
        let item_id = Uuid::new_v4().to_string();
        let price: f64 = sqlx::query_scalar(r#"SELECT price::float8 FROM "MenuItem" WHERE id = $1"#)
            .bind(&item.menu_item_id)
            .fetch_one(&mut *tx)
            .await
            .map_err(AppError::Db)?;
        sqlx::query(
            r#"INSERT INTO "OrderItem" (id, "orderId", "menuItemId", quantity, "unitPrice", total, status)
               VALUES ($1,$2,$3,$4,$5,$6,'PENDING')"#,
        )
        .bind(item_id)
        .bind(&order_id)
        .bind(&item.menu_item_id)
        .bind(item.quantity)
        .bind(price)
        .bind(price * item.quantity as f64)
        .execute(&mut *tx)
        .await
        .map_err(AppError::Db)?;

        let recipes = sqlx::query(
            r#"SELECT ri."ingredientId", ri.quantity FROM "RecipeItem" ri
               JOIN "Recipe" r ON r.id = ri."recipeId" WHERE r."menuItemId" = $1"#,
        )
        .bind(&item.menu_item_id)
        .fetch_all(&mut *tx)
        .await
        .map_err(AppError::Db)?;
        for recipe in recipes {
            let ingredient_id: String = recipe.get("ingredientId");
            let quantity: f64 = recipe.get("quantity");
            sqlx::query(
                r#"UPDATE "Inventory" SET quantity = quantity - $1, "updatedAt" = NOW()
                   WHERE "ingredientId" = $2"#,
            )
            .bind(quantity * item.quantity as f64)
            .bind(ingredient_id)
            .execute(&mut *tx)
            .await
            .map_err(AppError::Db)?;
        }
    }

    sqlx::query(
        r#"INSERT INTO "KitchenTicket" (id, "orderId", station, status, "createdAt")
           VALUES ($1,$2,'MAIN','PENDING',NOW())"#,
    )
    .bind(Uuid::new_v4().to_string())
    .bind(&order_id)
    .execute(&mut *tx)
    .await
    .map_err(AppError::Db)?;
    tx.commit().await.map_err(AppError::Db)?;

    let response = json!({
        "id": order_id,
        "orderNumber": order_number,
        "subtotal": subtotal,
        "tax": tax,
        "total": total,
        "status": "PENDING",
    });
    if let Some(key) = idem_key {
        sqlx::query(
            r#"UPDATE "IdempotencyKey" SET status = 'COMPLETED', response = $1
               WHERE scope = 'orders.create' AND key = $2"#,
        )
        .bind(response.to_string())
        .bind(key)
        .execute(&state.pool)
        .await
        .map_err(AppError::Db)?;
    }
    let _ = state.tx.send(format!("order:new:{}", order_id));
    Ok((StatusCode::CREATED, Json(response)))
}

async fn update_status(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Result<Json<Value>> {
    let status = body
        .get("status")
        .and_then(Value::as_str)
        .unwrap_or("PENDING")
        .to_string();
    sqlx::query(
        r#"UPDATE "Order" SET status = $1, "updatedAt" = NOW() WHERE id = $2 AND "deletedAt" IS NULL"#,
    )
    .bind(&status)
    .bind(&id)
    .execute(&state.pool)
    .await
    .map_err(AppError::Db)?;
    let _ = state.tx.send(format!("order:updated:{}", id));
    Ok(Json(json!({ "id": id, "status": status })))
}

async fn cancel(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<Value>> {
    let mut tx = state.pool.begin().await.map_err(AppError::Db)?;
    let items = sqlx::query(r#"SELECT "menuItemId", quantity FROM "OrderItem" WHERE "orderId" = $1"#)
        .bind(&id)
        .fetch_all(&mut *tx)
        .await
        .map_err(AppError::Db)?;
    for item in items {
        let menu_item_id: String = item.get("menuItemId");
        let quantity: i32 = item.get("quantity");
        let recipes = sqlx::query(
            r#"SELECT ri."ingredientId", ri.quantity FROM "RecipeItem" ri
               JOIN "Recipe" r ON r.id = ri."recipeId" WHERE r."menuItemId" = $1"#,
        )
        .bind(&menu_item_id)
        .fetch_all(&mut *tx)
        .await
        .map_err(AppError::Db)?;
        for recipe in recipes {
            let ingredient_id: String = recipe.get("ingredientId");
            let recipe_quantity: f64 = recipe.get("quantity");
            sqlx::query(
                r#"UPDATE "Inventory" SET quantity = quantity + $1, "updatedAt" = NOW()
                   WHERE "ingredientId" = $2"#,
            )
            .bind(recipe_quantity * quantity as f64)
            .bind(ingredient_id)
            .execute(&mut *tx)
            .await
            .map_err(AppError::Db)?;
        }
    }
    sqlx::query(
        r#"UPDATE "Order" SET status = 'CANCELLED', "updatedAt" = NOW()
           WHERE id = $1 AND "deletedAt" IS NULL"#,
    )
    .bind(&id)
    .execute(&mut *tx)
    .await
    .map_err(AppError::Db)?;
    tx.commit().await.map_err(AppError::Db)?;
    let _ = state.tx.send(format!("order:cancelled:{}", id));
    Ok(Json(json!({ "id": id, "status": "CANCELLED" })))
}
