use axum::{
    extract::{Extension, Path, Query, State},
    http::{HeaderMap, StatusCode},
    routing::{get, patch, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::{audit, money, AppState, CurrentUser};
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
    #[serde(alias = "branch_id", alias = "branchId")]
    branch_id: String,
    items: Vec<CreateOrderItem>,
    #[serde(rename = "type", default)]
    type_: Option<String>,
}

#[derive(Debug, Deserialize)]
struct CreateOrderItem {
    #[serde(alias = "menu_item_id", alias = "menuItemId")]
    menu_item_id: String,
    quantity: i32,
}

#[derive(Deserialize)]
struct TableRef {
    #[serde(alias = "table_id")]
    table_id: String,
}

#[derive(Deserialize)]
struct ItemStatus {
    status: String,
}

#[derive(Deserialize)]
struct SplitDraft {
    label: Option<String>,
    percentage: Option<f64>,
    #[serde(alias = "amount_minor")]
    amount_minor: Option<i64>,
}

#[derive(Deserialize)]
struct CreateSplits {
    mode: String,
    splits: Vec<SplitDraft>,
}

#[derive(Deserialize)]
struct SettleSplit {
    method: String,
    reference: Option<String>,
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
        .route("/:id/items/:itemId/status", patch(update_item_status))
        .route("/:id/link-table", post(link_table))
        .route("/:id/unlink-table", post(unlink_table))
        .route("/:id/transfer-table", post(transfer_table))
        .route("/:id/splits", get(get_splits).post(create_splits))
        .route("/:id/splits/:splitId/settle", post(settle_split))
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

async fn get_one(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<Value>> {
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
    Extension(actor): Extension<CurrentUser>,
    headers: HeaderMap,
    Json(req): Json<CreateOrder>,
) -> Result<(StatusCode, Json<Value>)> {
    if req.items.is_empty() {
        return Err(AppError::BadRequest(
            "Order must contain at least one item.".to_string(),
        ));
    }
    for item in &req.items {
        money::validate_quantity(item.quantity)?;
    }
    let branch_exists: bool =
        sqlx::query_scalar(r#"SELECT EXISTS(SELECT 1 FROM "Branch" WHERE id = $1)"#)
            .bind(&req.branch_id)
            .fetch_one(&state.pool)
            .await
            .map_err(AppError::Db)?;
    if !branch_exists {
        return Err(AppError::BadRequest("Unknown branch.".to_string()));
    }
    let idem_key = headers
        .get("Idempotency-Key")
        .and_then(|value| value.to_str().ok())
        .map(str::to_string);
    if let Some(key) = &idem_key {
        let expected_hash = format!("{:?}", req.items);
        let cached: Option<(String, String)> = sqlx::query_as(
            r#"SELECT response, "requestHash" FROM "IdempotencyKey"
               WHERE scope = 'orders.create' AND key = $1 AND status = 'COMPLETED'"#,
        )
        .bind(key)
        .fetch_optional(&state.pool)
        .await
        .map_err(AppError::Db)?;
        if let Some((response, hash)) = cached {
            if hash != expected_hash {
                return Err(AppError::BadRequest(
                    "Idempotency-Key was already used with a different payload.".to_string(),
                ));
            }
            if let Ok(value) = serde_json::from_str::<Value>(&response) {
                return Ok((StatusCode::OK, Json(value)));
            }
        }
        sqlx::query(
            r#"INSERT INTO "IdempotencyKey" (id, scope, key, "requestHash", status, "expiresAt")
               VALUES ($1, 'orders.create', $2, $3, 'PENDING', NOW() + INTERVAL '24 hours')
               ON CONFLICT DO NOTHING"#,
        )
        .bind(Uuid::new_v4().to_string())
        .bind(key)
        .bind(&expected_hash)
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
    // Tax is derived from the active database configuration, never from client input.
    let tax_rate: f64 = sqlx::query_as::<_, (f64, f64, f64)>(
        r#"SELECT cgst::float8, sgst::float8, igst::float8 FROM "TaxConfig"
           WHERE active = true ORDER BY "createdAt" DESC, id DESC LIMIT 1"#,
    )
    .fetch_optional(&mut *tx)
    .await
    .map_err(AppError::Db)?
    .map(|(cgst, sgst, igst)| money::effective_tax_rate(cgst, sgst, igst))
    .unwrap_or(0.0);
    let tax = subtotal * tax_rate / 100.0;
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
        let price: f64 =
            sqlx::query_scalar(r#"SELECT price::float8 FROM "MenuItem" WHERE id = $1"#)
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
                   WHERE "ingredientId" = $2 AND "branchId" = $3"#,
            )
            .bind(quantity * item.quantity as f64)
            .bind(ingredient_id)
            .bind(&req.branch_id)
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
    audit::record(
        &state.pool,
        Some(&actor.0),
        "CREATE",
        "Order",
        Some(&order_id),
        Some(json!({ "orderNumber": order_number, "total": total })),
    )
    .await
    .map_err(AppError::Db)?;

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
    Extension(actor): Extension<CurrentUser>,
    Path(id): Path<String>,
) -> Result<Json<Value>> {
    let mut tx = state.pool.begin().await.map_err(AppError::Db)?;
    let order: Option<(String, String)> = sqlx::query_as(
        r#"SELECT status, "branchId" FROM "Order" WHERE id = $1 AND "deletedAt" IS NULL"#,
    )
    .bind(&id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(AppError::Db)?;
    let (status, branch_id) = order.ok_or(AppError::NotFound)?;
    if status == "CANCELLED" {
        return Ok(Json(json!({ "id": id, "status": "CANCELLED" })));
    }
    let items =
        sqlx::query(r#"SELECT "menuItemId", quantity FROM "OrderItem" WHERE "orderId" = $1"#)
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
                   WHERE "ingredientId" = $2 AND "branchId" = $3"#,
            )
            .bind(recipe_quantity * quantity as f64)
            .bind(ingredient_id)
            .bind(&branch_id)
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
    audit::record(
        &state.pool,
        Some(&actor.0),
        "CANCEL",
        "Order",
        Some(&id),
        None,
    )
    .await
    .map_err(AppError::Db)?;
    let _ = state.tx.send(format!("order:cancelled:{}", id));
    Ok(Json(json!({ "id": id, "status": "CANCELLED" })))
}

async fn order_summary(pool: &sqlx::PgPool, id: &str) -> Result<Value> {
    let row = sqlx::query(
        r#"SELECT json_build_object(
               'id', o.id, 'orderNumber', o."orderNumber", 'status', o.status,
               'type', o.type, 'total', o.total::float8, 'tableId', o."tableId",
               'createdAt', o."createdAt",
               'itemCount', (SELECT COUNT(*) FROM "OrderItem" oi WHERE oi."orderId" = o.id)
           ) AS value FROM "Order" o WHERE o.id = $1"#,
    )
    .bind(id)
    .fetch_optional(pool)
    .await
    .map_err(AppError::Db)?
    .ok_or(AppError::NotFound)?;
    Ok(row.get("value"))
}

async fn table_exists(pool: &sqlx::PgPool, id: &str) -> Result<bool> {
    sqlx::query_scalar(r#"SELECT EXISTS(SELECT 1 FROM "DiningTable" WHERE id = $1)"#)
        .bind(id)
        .fetch_one(pool)
        .await
        .map_err(AppError::Db)
}

async fn set_table_status(pool: &sqlx::PgPool, id: &str, status: &str) -> Result<()> {
    sqlx::query(r#"UPDATE "DiningTable" SET status = $1 WHERE id = $2"#)
        .bind(status)
        .bind(id)
        .execute(pool)
        .await
        .map_err(AppError::Db)?;
    Ok(())
}

async fn update_item_status(
    State(state): State<Arc<AppState>>,
    Path((id, item_id)): Path<(String, String)>,
    Json(req): Json<ItemStatus>,
) -> Result<Json<Value>> {
    sqlx::query(r#"UPDATE "OrderItem" SET status = $1 WHERE id = $2 AND "orderId" = $3"#)
        .bind(&req.status)
        .bind(&item_id)
        .bind(&id)
        .execute(&state.pool)
        .await
        .map_err(AppError::Db)?;
    Ok(Json(
        json!({ "id": item_id, "orderId": id, "status": req.status }),
    ))
}

async fn link_table(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(req): Json<TableRef>,
) -> Result<Json<Value>> {
    if !table_exists(&state.pool, &req.table_id).await? {
        return Err(AppError::BadRequest("Unknown table.".to_string()));
    }
    let mut tx = state.pool.begin().await.map_err(AppError::Db)?;
    let old: Option<String> = sqlx::query_scalar(r#"SELECT "tableId" FROM "Order" WHERE id = $1"#)
        .bind(&id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(AppError::Db)?
        .ok_or(AppError::NotFound)?;
    sqlx::query(r#"UPDATE "Order" SET "tableId" = $1, "updatedAt" = NOW() WHERE id = $2"#)
        .bind(&req.table_id)
        .bind(&id)
        .execute(&mut *tx)
        .await
        .map_err(AppError::Db)?;
    if let Some(old) = old {
        if old != req.table_id {
            set_table_status(&state.pool, &old, "AVAILABLE").await?;
        }
    }
    set_table_status(&state.pool, &req.table_id, "OCCUPIED").await?;
    tx.commit().await.map_err(AppError::Db)?;
    Ok(Json(order_summary(&state.pool, &id).await?))
}

async fn unlink_table(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<Value>> {
    let mut tx = state.pool.begin().await.map_err(AppError::Db)?;
    let old: Option<String> = sqlx::query_scalar(r#"SELECT "tableId" FROM "Order" WHERE id = $1"#)
        .bind(&id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(AppError::Db)?
        .ok_or(AppError::NotFound)?;
    sqlx::query(r#"UPDATE "Order" SET "tableId" = NULL, "updatedAt" = NOW() WHERE id = $1"#)
        .bind(&id)
        .execute(&mut *tx)
        .await
        .map_err(AppError::Db)?;
    if let Some(old) = old {
        set_table_status(&state.pool, &old, "AVAILABLE").await?;
    }
    tx.commit().await.map_err(AppError::Db)?;
    Ok(Json(order_summary(&state.pool, &id).await?))
}

async fn transfer_table(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(req): Json<TableRef>,
) -> Result<Json<Value>> {
    link_table(State(state), Path(id), Json(req)).await
}

async fn order_total_minor(pool: &sqlx::PgPool, id: &str) -> Result<i64> {
    let total: f64 = sqlx::query_scalar(r#"SELECT total::float8 FROM "Order" WHERE id = $1"#)
        .bind(id)
        .fetch_optional(pool)
        .await
        .map_err(AppError::Db)?
        .ok_or(AppError::NotFound)?;
    Ok((total * 100.0).round() as i64)
}

async fn get_splits(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<Value>> {
    let total_minor = order_total_minor(&state.pool, &id).await?;
    let row: Option<(Value, chrono::NaiveDateTime, chrono::NaiveDateTime)> = sqlx::query_as(
        r#"SELECT splits, "createdAt", "updatedAt" FROM "OrderSplit" WHERE "orderId" = $1"#,
    )
    .bind(&id)
    .fetch_optional(&state.pool)
    .await
    .map_err(AppError::Db)?;
    let (splits, created, updated) = row.unwrap_or_else(|| {
        (
            json!([]),
            chrono::Utc::now().naive_utc(),
            chrono::Utc::now().naive_utc(),
        )
    });
    Ok(Json(json!({
        "orderId": id, "totalMinor": total_minor, "splits": splits,
        "createdAt": created, "updatedAt": updated,
    })))
}

fn split_amounts(mode: &str, drafts: &[SplitDraft], total: i64) -> Result<Vec<i64>> {
    if drafts.is_empty() {
        return Err(AppError::BadRequest(
            "At least one split is required.".to_string(),
        ));
    }
    let count = drafts.len() as i64;
    let amounts: Vec<i64> = match mode {
        "EQUAL" => {
            let base = total / count;
            let mut values = vec![base; drafts.len()];
            values[drafts.len() - 1] += total - base * count;
            values
        }
        "PERCENTAGE" => {
            let mut values: Vec<i64> = drafts
                .iter()
                .map(|s| ((total as f64) * s.percentage.unwrap_or(0.0) / 100.0).round() as i64)
                .collect();
            let used: i64 = values.iter().sum();
            values[drafts.len() - 1] += total - used;
            values
        }
        "CUSTOM" => drafts.iter().map(|s| s.amount_minor.unwrap_or(0)).collect(),
        other => return Err(AppError::BadRequest(format!("Unknown split mode: {other}"))),
    };
    if amounts.iter().any(|amount| *amount < 0) || amounts.iter().sum::<i64>() != total {
        return Err(AppError::BadRequest(
            "Split amounts must sum to the order total.".to_string(),
        ));
    }
    Ok(amounts)
}

async fn create_splits(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(req): Json<CreateSplits>,
) -> Result<Json<Value>> {
    let total = order_total_minor(&state.pool, &id).await?;
    let amounts = split_amounts(&req.mode, &req.splits, total)?;
    let splits: Vec<Value> = req
        .splits
        .iter()
        .enumerate()
        .map(|(index, draft)| {
            json!({
                "id": format!("split-{}", index + 1),
                "label": draft.label,
                "amountMinor": amounts[index],
                "percentage": draft.percentage,
                "settled": false,
                "method": Value::Null,
                "reference": Value::Null,
                "settledAt": Value::Null,
            })
        })
        .collect();
    let split_id = format!("split-{}", id);
    sqlx::query(
        r#"INSERT INTO "OrderSplit" (id, "orderId", "totalMinor", splits, "createdAt", "updatedAt")
           VALUES ($1,$2,$3,$4,NOW(),NOW())
           ON CONFLICT (id) DO UPDATE SET splits = EXCLUDED.splits, "totalMinor" = EXCLUDED."totalMinor", "updatedAt" = NOW()"#,
    )
    .bind(&split_id)
    .bind(&id)
    .bind(total)
    .bind(json!(splits))
    .execute(&state.pool)
    .await
    .map_err(AppError::Db)?;
    get_splits(State(state), Path(id)).await
}

async fn settle_split(
    State(state): State<Arc<AppState>>,
    Path((id, split_id)): Path<(String, String)>,
    Json(req): Json<SettleSplit>,
) -> Result<Json<Value>> {
    let mut tx = state.pool.begin().await.map_err(AppError::Db)?;
    let row: Option<Value> =
        sqlx::query_scalar(r#"SELECT splits FROM "OrderSplit" WHERE "orderId" = $1"#)
            .bind(&id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(AppError::Db)?;
    let mut splits = row.ok_or(AppError::NotFound)?;
    let amount_minor;
    let all_settled;
    {
        let entries = splits.as_array_mut().ok_or(AppError::Internal)?;
        let entry = entries
            .iter_mut()
            .find(|entry| entry.get("id").and_then(Value::as_str) == Some(split_id.as_str()))
            .ok_or(AppError::NotFound)?;
        if entry
            .get("settled")
            .and_then(Value::as_bool)
            .unwrap_or(false)
        {
            return Err(AppError::BadRequest("Split already settled.".to_string()));
        }
        amount_minor = entry
            .get("amountMinor")
            .and_then(Value::as_i64)
            .unwrap_or(0);
        entry["settled"] = json!(true);
        entry["method"] = json!(req.method);
        entry["reference"] = json!(req.reference);
        entry["settledAt"] = json!(chrono::Utc::now().to_rfc3339());
        all_settled = entries.iter().all(|entry| {
            entry
                .get("settled")
                .and_then(Value::as_bool)
                .unwrap_or(false)
        });
    }

    sqlx::query(r#"UPDATE "OrderSplit" SET splits = $1, "updatedAt" = NOW() WHERE "orderId" = $2"#)
        .bind(&splits)
        .bind(&id)
        .execute(&mut *tx)
        .await
        .map_err(AppError::Db)?;
    sqlx::query(
        r#"INSERT INTO "Payment" (id, "orderId", method, amount, reference, status, "createdAt")
           VALUES ($1,$2,$3,$4,$5,'SUCCESS',NOW())"#,
    )
    .bind(Uuid::new_v4().to_string())
    .bind(&id)
    .bind(&req.method)
    .bind(amount_minor as f64 / 100.0)
    .bind(req.reference)
    .execute(&mut *tx)
    .await
    .map_err(AppError::Db)?;
    if all_settled {
        sqlx::query(
            r#"UPDATE "Order" SET status = 'COMPLETED', "updatedAt" = NOW() WHERE id = $1"#,
        )
        .bind(&id)
        .execute(&mut *tx)
        .await
        .map_err(AppError::Db)?;
    }
    tx.commit().await.map_err(AppError::Db)?;
    get_splits(State(state), Path(id)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_web_camel_case_order_payload() {
        let parsed: CreateOrder = serde_json::from_str(
            r#"{"branchId":"branch-main","type":"DINE_IN","items":[{"menuItemId":"item-1","quantity":2}]}"#,
        )
        .expect("web order payload");
        assert_eq!(parsed.branch_id, "branch-main");
        assert_eq!(parsed.items[0].menu_item_id, "item-1");
        assert_eq!(parsed.items[0].quantity, 2);
    }

    fn draft(percentage: Option<f64>, amount: Option<i64>) -> SplitDraft {
        SplitDraft {
            label: None,
            percentage,
            amount_minor: amount,
        }
    }

    #[test]
    fn split_amounts_always_sum_to_total() {
        let equal =
            split_amounts("EQUAL", &[draft(None, None), draft(None, None)], 1001).expect("equal");
        assert_eq!(equal.iter().sum::<i64>(), 1001);

        let percent = split_amounts(
            "PERCENTAGE",
            &[draft(Some(25.0), None), draft(Some(75.0), None)],
            1000,
        )
        .expect("percentage");
        assert_eq!(percent.iter().sum::<i64>(), 1000);

        let custom = split_amounts(
            "CUSTOM",
            &[draft(None, Some(400)), draft(None, Some(600))],
            1000,
        )
        .expect("custom");
        assert_eq!(custom.iter().sum::<i64>(), 1000);
    }

    #[test]
    fn rejects_splits_that_do_not_match_total() {
        assert!(split_amounts("CUSTOM", &[draft(None, Some(100))], 1000).is_err());
    }
}
