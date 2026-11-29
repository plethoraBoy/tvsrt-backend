use axum::{
    extract::{Path, Query, State},
    routing::{get, patch},
    Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::Row;
use std::sync::Arc;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Default, Deserialize)]
struct TicketFilter {
    #[serde(default)]
    branch_id: String,
}

#[derive(Deserialize)]
struct UpdateTicket {
    status: String,
}

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/tickets", get(list))
        .route("/tickets/:id", patch(update))
}

const TICKET_JSON: &str = r#"json_build_object(
    'id', kt.id, 'orderId', kt."orderId", 'station', kt.station, 'status', kt.status,
    'priority', kt.priority, 'createdAt', kt."createdAt", 'startedAt', kt."startedAt",
    'readyAt', kt."readyAt",
    'order', CASE WHEN o.id IS NULL THEN NULL ELSE json_build_object(
        'orderNumber', o."orderNumber",
        'table', (SELECT json_build_object('number', dt.number) FROM "DiningTable" dt WHERE dt.id = o."tableId"),
        'items', (SELECT COALESCE(json_agg(json_build_object(
            'id', oi.id, 'quantity', oi.quantity, 'total', oi.total,
            'menuItem', json_build_object('name', mi.name))), '[]'::json)
            FROM "OrderItem" oi LEFT JOIN "MenuItem" mi ON mi.id = oi."menuItemId"
            WHERE oi."orderId" = o.id)
    ) END
)"#;

async fn list(
    State(state): State<Arc<AppState>>,
    Query(filter): Query<TicketFilter>,
) -> Result<Json<Vec<Value>>> {
    let sql = format!(
        r#"SELECT {TICKET_JSON} AS value FROM "KitchenTicket" kt
           LEFT JOIN "Order" o ON o.id = kt."orderId"
           WHERE ($1 = '' OR o."branchId" = $1)
           ORDER BY kt."createdAt" DESC LIMIT 200"#
    );
    let rows = sqlx::query(&sql)
        .bind(&filter.branch_id)
        .fetch_all(&state.pool)
        .await
        .map_err(AppError::Db)?;
    Ok(Json(rows.into_iter().map(|row| row.get("value")).collect()))
}

async fn update(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(req): Json<UpdateTicket>,
) -> Result<Json<Value>> {
    sqlx::query(r#"UPDATE "KitchenTicket" SET status = $1 WHERE id = $2"#)
        .bind(&req.status)
        .bind(&id)
        .execute(&state.pool)
        .await
        .map_err(AppError::Db)?;
    let _ = state.tx.send(format!("ticket:updated:{}", id));
    Ok(Json(json!({ "id": id, "status": req.status })))
}
