use axum::{extract::{Query, State}, routing::get, Json, Router};
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::Row;
use std::sync::Arc;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Default, Deserialize)]
pub struct Filters {
    #[serde(default)]
    pub from: String,
    #[serde(default)]
    pub to: String,
    #[serde(default)]
    pub branch_id: String,
    #[serde(default)]
    pub page: i64,
    #[serde(default)]
    pub page_size: i64,
}

const ORDER_WINDOW: &str = r#"
    ($3 = '' OR o."branchId" = $3)
    AND ($1 = '' OR o."createdAt" >= NULLIF($1, '')::date)
    AND ($2 = '' OR o."createdAt" < (NULLIF($2, '')::date + INTERVAL '1 day'))
    AND o."deletedAt" IS NULL
"#;

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/dashboard", get(dashboard))
        .route("/sales", get(sales))
        .route("/sales/paged", get(sales_paged))
        .route("/summary", get(summary))
        .route("/inventory", get(inventory))
        .route("/staff", get(staff))
        .route("/analytics", get(analytics))
        .route("/reorder/alerts", get(reorder_alerts))
        .route("/summary-legacy", get(legacy_summary))
}

pub fn ingredients_router() -> Router<Arc<AppState>> {
    Router::new().route("/reorder/alerts", get(reorder_alerts))
}

pub async fn reorder_alerts(
    State(state): State<Arc<AppState>>,
    Query(filters): Query<Filters>,
) -> Result<Json<Value>> {
    let rows = sqlx::query(
        r#"SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json) AS value FROM (
            SELECT inv."ingredientId", i.id AS ingredient_id,
                   json_build_object('id', i.id, 'name', i.name, 'unit', i.unit, 'minStock', i."minStock") AS ingredient,
                   inv.quantity, i."minStock", i.unit,
                   GREATEST(i."minStock" - inv.quantity, 0) AS "suggestedQty"
            FROM "Inventory" inv JOIN "Ingredient" i ON i.id = inv."ingredientId"
            WHERE inv.quantity < i."minStock" AND ($1 = '' OR inv."branchId" = $1)
        ) t"#,
    )
    .bind(&filters.branch_id)
    .fetch_one(&state.pool)
    .await
    .map_err(AppError::Db)?;
    Ok(Json(rows.get::<Value, _>("value")))
}

async fn scalar(state: &AppState, sql: &str, filters: &Filters) -> Result<Value> {
    let row = sqlx::query(sql)
        .bind(&filters.from)
        .bind(&filters.to)
        .bind(&filters.branch_id)
        .fetch_one(&state.pool)
        .await
        .map_err(AppError::Db)?;
    Ok(row.get::<Value, _>(0))
}

async fn dashboard(
    State(state): State<Arc<AppState>>,
    Query(filters): Query<Filters>,
) -> Result<Json<Value>> {
    let sql = format!(
        r#"SELECT json_build_object(
            'totalSales', COALESCE((SELECT SUM("total")::float8 FROM "Order" o WHERE {ORDER_WINDOW}), 0),
            'totalOrders', (SELECT COUNT(*) FROM "Order" o WHERE {ORDER_WINDOW}),
            'avgOrderValue', COALESCE((SELECT AVG("total")::float8 FROM "Order" o WHERE {ORDER_WINDOW}), 0),
            'pending', (SELECT COUNT(*) FROM "Order" o WHERE {ORDER_WINDOW} AND o.status = 'PENDING'),
            'completed', (SELECT COUNT(*) FROM "Order" o WHERE {ORDER_WINDOW} AND o.status = 'COMPLETED'),
            'cancelled', (SELECT COUNT(*) FROM "Order" o WHERE {ORDER_WINDOW} AND o.status = 'CANCELLED'),
            'lowStock', COALESCE((SELECT json_agg(json_build_object(
                'id', inv."ingredientId", 'ingredientId', inv."ingredientId",
                'ingredient', json_build_object('name', i.name),
                'quantity', inv.quantity, 'minStock', i."minStock", 'unit', i.unit
            )) FROM "Inventory" inv JOIN "Ingredient" i ON i.id = inv."ingredientId"
                WHERE inv.quantity < i."minStock"), '[]'::json),
            'bestSellers', COALESCE((SELECT json_agg(json_build_object('name', name, 'quantity', qty))
                FROM (SELECT mi.name, SUM(oi.quantity)::bigint AS qty
                      FROM "OrderItem" oi JOIN "MenuItem" mi ON mi.id = oi."menuItemId"
                      GROUP BY mi.name ORDER BY qty DESC LIMIT 5) top), '[]'::json),
            'recent', COALESCE((SELECT json_agg(row_to_json(recent)) FROM (
                SELECT o.id, o."orderNumber", o.status, o.total, o."createdAt"
                FROM "Order" o WHERE {ORDER_WINDOW} ORDER BY o."createdAt" DESC LIMIT 5
            ) recent), '[]'::json)
        ) AS value"#
    );
    Ok(Json(scalar(&state, &sql, &filters).await?))
}

async fn sales(
    State(state): State<Arc<AppState>>,
    Query(filters): Query<Filters>,
) -> Result<Json<Value>> {
    let sql = format!(
        r#"SELECT json_build_object(
            'totalSales', COALESCE((SELECT SUM("total")::float8 FROM "Order" o WHERE {ORDER_WINDOW}), 0),
            'totalOrders', (SELECT COUNT(*) FROM "Order" o WHERE {ORDER_WINDOW}),
            'avgOrderValue', COALESCE((SELECT AVG("total")::float8 FROM "Order" o WHERE {ORDER_WINDOW}), 0),
            'byDay', COALESCE((SELECT json_agg(json_build_object('date', day, 'total', total, 'orders', orders))
                FROM (SELECT to_char(date_trunc('day', o."createdAt"), 'YYYY-MM-DD') AS day,
                             COALESCE(SUM(o.total), 0)::float8 AS total, COUNT(*)::bigint AS orders
                      FROM "Order" o WHERE {ORDER_WINDOW}
                      GROUP BY day ORDER BY day) days), '[]'::json),
            'topItems', COALESCE((SELECT json_agg(json_build_object('name', name, 'quantity', qty, 'revenue', revenue))
                FROM (SELECT mi.name, SUM(oi.quantity)::bigint AS qty, SUM(oi.total)::float8 AS revenue
                      FROM "OrderItem" oi JOIN "MenuItem" mi ON mi.id = oi."menuItemId"
                      GROUP BY mi.name ORDER BY qty DESC LIMIT 10) top), '[]'::json),
            'paymentBreakdown', COALESCE((SELECT json_agg(json_build_object('method', method, 'total', total))
                FROM (SELECT p.method, SUM(p.amount)::float8 AS total FROM "Payment" p
                      GROUP BY p.method) methods), '[]'::json)
        ) AS value"#
    );
    Ok(Json(scalar(&state, &sql, &filters).await?))
}

async fn sales_paged(
    State(state): State<Arc<AppState>>,
    Query(filters): Query<Filters>,
) -> Result<Json<Value>> {
    let page = filters.page.max(1);
    let page_size = filters.page_size.clamp(1, 200);
    let sql = format!(
        r#"SELECT json_build_object(
            'data', COALESCE((SELECT json_agg(row_to_json(rows)) FROM (
                SELECT o.id, o."orderNumber", o.type, o.status, o.total, o."createdAt",
                       (SELECT json_build_object('number', dt.number) FROM "DiningTable" dt WHERE dt.id = o."tableId") AS "table",
                       (SELECT json_agg(row_to_json(oi)) FROM "OrderItem" oi WHERE oi."orderId" = o.id) AS items
                FROM "Order" o WHERE {ORDER_WINDOW}
                ORDER BY o."createdAt" DESC OFFSET $4 LIMIT $5
            ) rows), '[]'::json),
            'page', $4::bigint / $5::bigint + 1,
            'pageSize', $5::bigint,
            'total', (SELECT COUNT(*) FROM "Order" o WHERE {ORDER_WINDOW}),
            'totalPages', ((SELECT COUNT(*) FROM "Order" o WHERE {ORDER_WINDOW}) + $5::bigint - 1) / $5::bigint
        ) AS value"#
    );
    let row = sqlx::query(&sql)
        .bind(&filters.from)
        .bind(&filters.to)
        .bind(&filters.branch_id)
        .bind((page - 1) * page_size)
        .bind(page_size)
        .fetch_one(&state.pool)
        .await
        .map_err(AppError::Db)?;
    Ok(Json(row.get::<Value, _>(0)))
}

async fn summary(
    State(state): State<Arc<AppState>>,
    Query(filters): Query<Filters>,
) -> Result<Json<Value>> {
    let sql = format!(
        r#"SELECT json_build_object(
            'generatedAt', to_char(NOW(), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
            'period', json_build_object('from', NULLIF($1, ''), 'to', NULLIF($2, '')),
            'sales', json_build_object(
                'total', COALESCE((SELECT SUM("total")::float8 FROM "Order" o WHERE {ORDER_WINDOW}), 0),
                'orders', (SELECT COUNT(*) FROM "Order" o WHERE {ORDER_WINDOW}),
                'average', COALESCE((SELECT AVG("total")::float8 FROM "Order" o WHERE {ORDER_WINDOW}), 0)),
            'orders', json_build_object(
                'pending', (SELECT COUNT(*) FROM "Order" o WHERE {ORDER_WINDOW} AND o.status = 'PENDING'),
                'completed', (SELECT COUNT(*) FROM "Order" o WHERE {ORDER_WINDOW} AND o.status = 'COMPLETED'),
                'cancelled', (SELECT COUNT(*) FROM "Order" o WHERE {ORDER_WINDOW} AND o.status = 'CANCELLED')),
            'cart', json_build_object('drafts', (SELECT COUNT(*) FROM "PosDraft")),
            'staff', json_build_object('active', (SELECT COUNT(*) FROM "User" WHERE active = true AND "deletedAt" IS NULL)),
            'procurement', json_build_object('orders', (SELECT COUNT(*) FROM "PurchaseOrder")),
            'comparison', json_build_object('previous', 0)
        ) AS value"#
    );
    Ok(Json(scalar(&state, &sql, &filters).await?))
}

async fn inventory(
    State(state): State<Arc<AppState>>,
    Query(filters): Query<Filters>,
) -> Result<Json<Value>> {
    let rows = sqlx::query(
        r#"SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json) AS value FROM (
            SELECT inv.id, inv."branchId", inv."ingredientId", inv.quantity,
                   to_jsonb(i) AS ingredient, to_jsonb(b) AS branch
            FROM "Inventory" inv
            JOIN "Ingredient" i ON i.id = inv."ingredientId"
            LEFT JOIN "Branch" b ON b.id = inv."branchId"
            WHERE ($1 = '' OR inv."branchId" = $1)
        ) t"#,
    )
    .bind(&filters.branch_id)
    .fetch_one(&state.pool)
    .await
    .map_err(AppError::Db)?;
    Ok(Json(rows.get::<Value, _>("value")))
}

async fn staff(
    State(state): State<Arc<AppState>>,
    Query(filters): Query<Filters>,
) -> Result<Json<Value>> {
    let rows = sqlx::query(
        r#"SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json) AS value FROM (
            SELECT u.id, u.name, u.email, u.active, u."roleId", u."branchId", u."createdAt",
                   to_jsonb(r) AS role, to_jsonb(b) AS branch
            FROM "User" u
            LEFT JOIN "Role" r ON r.id = u."roleId"
            LEFT JOIN "Branch" b ON b.id = u."branchId"
            WHERE u."deletedAt" IS NULL AND ($1 = '' OR u."branchId" = $1)
        ) t"#,
    )
    .bind(&filters.branch_id)
    .fetch_one(&state.pool)
    .await
    .map_err(AppError::Db)?;
    Ok(Json(rows.get::<Value, _>("value")))
}

async fn analytics(
    State(state): State<Arc<AppState>>,
    Query(_filters): Query<Filters>,
) -> Result<Json<Value>> {
    let row = sqlx::query(
        r#"SELECT json_build_object(
            'customerLifetimeValue', COALESCE((SELECT json_agg(row_to_json(clv)) FROM (
                SELECT c.id AS "customerId", c.name, COALESCE(SUM(o.total), 0) AS value
                FROM "Customer" c LEFT JOIN "Order" o ON o."customerId" = c.id
                GROUP BY c.id, c.name) clv), '[]'::json),
            'retention', COALESCE((SELECT json_agg(row_to_json(ret)) FROM (
                SELECT to_char(date_trunc('month', "createdAt"), 'YYYY-MM') AS label,
                       COUNT(*)::bigint AS value FROM "Customer" GROUP BY label) ret), '[]'::json),
            'reorderSuggestions', COALESCE((SELECT json_agg(row_to_json(reorder)) FROM (
                SELECT i.id AS "ingredientId", json_build_object('name', i.name) AS ingredient,
                       inv.quantity, i."minStock",
                       GREATEST(i."minStock" - inv.quantity, 0) AS "suggestedQty", i.unit
                FROM "Inventory" inv JOIN "Ingredient" i ON i.id = inv."ingredientId"
                WHERE inv.quantity < i."minStock") reorder), '[]'::json),
            'wastageImpact', COALESCE((SELECT json_agg(row_to_json(waste)) FROM (
                SELECT json_build_object('name', i.name) AS ingredient,
                       SUM(w.quantity)::float8 AS quantity
                FROM "WasteRecord" w JOIN "Ingredient" i ON i.id = w."ingredientId"
                GROUP BY i.name) waste), '[]'::json)
        ) AS value"#,
    )
    .fetch_one(&state.pool)
    .await
    .map_err(AppError::Db)?;
    Ok(Json(row.get::<Value, _>("value")))
}

async fn legacy_summary(
    State(state): State<Arc<AppState>>,
) -> Result<Json<Value>> {
    Ok(Json(json!({
        "total_orders": sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM \"Order\" WHERE \"deletedAt\" IS NULL")
            .fetch_one(&state.pool).await.map_err(AppError::Db)?,
        "total_revenue": sqlx::query_scalar::<_, f64>("SELECT COALESCE(SUM(total::float8), 0) FROM \"Order\" WHERE \"deletedAt\" IS NULL")
            .fetch_one(&state.pool).await.map_err(AppError::Db)?,
    })))
}
