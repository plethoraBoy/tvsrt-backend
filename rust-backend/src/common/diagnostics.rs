use axum::{extract::State, Json, Router};
use serde_json::{json, Value};
use sqlx::{PgPool, Row};
use std::sync::Arc;

use crate::common::AppState;
use crate::errors::{AppError, Result};

const CRITICAL_TABLES: &[&str] = &[
    "Branch", "User", "Role", "Permission", "RolePermission", "MenuItem", "MenuCategory",
    "Inventory", "Ingredient", "Order", "OrderItem", "Payment", "Refund", "Invoice",
    "KitchenTicket", "Customer", "Setting", "TaxConfig", "AuditLog", "IdempotencyKey",
    "DiningTable", "Floor", "Supplier", "PurchaseOrder", "LoyaltyConfig", "OrderSplit",
    "TableMergeGroup", "WorkflowApproval", "Tenant", "Plan", "Subscription",
];

const REQUIRED_COLUMNS: &[(&str, &str)] = &[
    ("Order", "deletedAt"),
    ("Order", "branchId"),
    ("MenuItem", "deletedAt"),
    ("MenuItem", "price"),
    ("Payment", "orderId"),
    ("Payment", "amount"),
    ("Invoice", "orderId"),
    ("KitchenTicket", "orderId"),
    ("IdempotencyKey", "id"),
    ("Setting", "key"),
    ("Customer", "loyaltyPoints"),
    ("AuditLog", "userId"),
    ("RolePermission", "roleId"),
    ("RolePermission", "permissionId"),
];

pub fn router() -> Router<Arc<AppState>> {
    Router::new().route("/", axum::routing::get(handler))
}

pub async fn handler(State(state): State<Arc<AppState>>) -> Result<Json<Value>> {
    let report = collect(&state.pool).await?;
    tracing::info!(
        missing_tables = report.get("missingTables").and_then(|value| value.as_array()).map(|a| a.len()).unwrap_or(0),
        missing_columns = report.get("missingColumns").and_then(|value| value.as_array()).map(|a| a.len()).unwrap_or(0),
        "diagnostics requested"
    );
    Ok(Json(report))
}

async fn collect(pool: &PgPool) -> Result<Value> {
    let context = sqlx::query(
        "SELECT current_database()::text AS database, current_schema()::text AS schema, \
         current_setting('search_path')::text AS search_path, version()::text AS version",
    )
    .fetch_one(pool)
    .await
    .map_err(AppError::Db)?;

    let mut tables = Vec::new();
    let mut missing_tables = Vec::new();
    for name in CRITICAL_TABLES {
        let exists: bool = sqlx::query_scalar("SELECT to_regclass($1) IS NOT NULL")
            .bind(format!("public.\"{name}\""))
            .fetch_one(pool)
            .await
            .map_err(AppError::Db)?;
        if !exists {
            missing_tables.push(json!(name));
            tables.push(json!({ "name": name, "exists": false }));
            continue;
        }
        let count: i64 = sqlx::query_scalar(&format!("SELECT COUNT(*) FROM \"{name}\""))
            .fetch_one(pool)
            .await
            .map_err(AppError::Db)?;
        let columns: Vec<Value> = sqlx::query(
            "SELECT column_name::text, data_type::text, is_nullable::text \
             FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 \
             ORDER BY ordinal_position",
        )
        .bind(name)
        .fetch_all(pool)
        .await
        .map_err(AppError::Db)?
        .into_iter()
        .map(|row| json!({ "column": row.get::<String, _>(0), "type": row.get::<String, _>(1), "nullable": row.get::<String, _>(2) }))
        .collect();
        tables.push(json!({ "name": name, "exists": true, "rows": count, "columns": columns }));
    }

    let mut missing_columns = Vec::new();
    for (table, column) in REQUIRED_COLUMNS {
        let exists: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM information_schema.columns \
             WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2)",
        )
        .bind(table)
        .bind(column)
        .fetch_one(pool)
        .await
        .map_err(AppError::Db)?;
        if !exists {
            missing_columns.push(json!({ "table": table, "column": column }));
        }
    }

    let rls: Vec<Value> = sqlx::query(
        "SELECT c.relname::text AS table, c.relrowsecurity AS rls \
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace \
         WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY c.relname",
    )
    .fetch_all(pool)
    .await
    .map_err(AppError::Db)?
    .into_iter()
    .map(|row| json!({ "table": row.get::<String, _>("table"), "rls": row.get::<bool, _>("rls") }))
    .collect();

    Ok(json!({
        "database": context.get::<String, _>("database"),
        "schema": context.get::<String, _>("schema"),
        "searchPath": context.get::<String, _>("search_path"),
        "serverVersion": context.get::<String, _>("version"),
        "tables": tables,
        "missingTables": missing_tables,
        "missingColumns": missing_columns,
        "rls": rls,
    }))
}
