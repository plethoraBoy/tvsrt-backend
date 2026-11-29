//! Fallback for endpoints the handwritten modules do not own yet.
//! Tables and columns are validated against information_schema before any SQL
//! is built, so request data can never become SQL identifiers.

use axum::{
    extract::{Request, State},
    http::{Method, StatusCode},
    response::{IntoResponse, Response},
};
use serde_json::{json, Value};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::AppState;
use crate::errors::{AppError, Result};

/// (path prefix, table, id column). Longest prefix wins.
const RESOURCES: &[(&str, &str, &str)] = &[
    ("menu-items/addon-groups", "AddonGroup", "id"),
    ("menu-items/variants", "MenuVariant", "id"),
    ("menu-items/addons", "Addon", "id"),
    ("menu-items", "MenuItem", "id"),
    ("menu-csv", "MenuItem", "id"),
    ("categories", "MenuCategory", "id"),
    ("products", "MenuItem", "id"),
    ("branches", "Branch", "id"),
    ("users/roles", "Role", "id"),
    ("users/shifts", "Shift", "id"),
    ("users/attendance", "Attendance", "id"),
    ("users", "User", "id"),
    ("roles", "Role", "id"),
    ("permissions", "Permission", "id"),
    ("page-access", "PageAccessGrant", "id"),
    ("plans", "Plan", "id"),
    ("tenants", "Tenant", "id"),
    ("customers", "Customer", "id"),
    ("orders/by-tables", "Order", "id"),
    ("orders", "Order", "id"),
    ("billing", "Invoice", "id"),
    ("payments", "Payment", "id"),
    ("payments/refunds", "Refund", "id"),
    ("payments/discounts", "Discount", "id"),
    ("payments/tax-configs", "TaxConfig", "id"),
    ("invoices", "Invoice", "id"),
    ("floors/tables", "DiningTable", "id"),
    ("floors/merge-groups", "TableMergeGroup", "id"),
    ("floors", "Floor", "id"),
    ("reservations", "Reservation", "id"),
    ("kitchen/tickets", "KitchenTicket", "id"),
    ("kitchen/stations", "KitchenStation", "id"),
    ("ingredients/inventory", "Inventory", "ingredientId"),
    ("ingredients/suppliers", "Supplier", "id"),
    ("ingredients/batches", "IngredientBatch", "id"),
    ("ingredients/purchase-orders", "PurchaseOrder", "id"),
    ("ingredients", "Ingredient", "id"),
    ("waste", "WasteRecord", "id"),
    ("recipes", "Recipe", "id"),
    ("suppliers", "Supplier", "id"),
    ("tables", "DiningTable", "id"),
    ("taxes", "TaxConfig", "id"),
    ("discounts", "Discount", "id"),
    ("modifiers", "Addon", "id"),
    ("variants", "MenuVariant", "id"),
    ("audit", "AuditLog", "id"),
    ("settings/theme-config", "Setting", "key"),
    ("settings", "Setting", "key"),
    ("pos-drafts", "PosDraft", "key"),
    ("automation/rules", "WorkflowRule", "id"),
    ("automation/approvals", "WorkflowApproval", "id"),
    ("automation/runs", "WorkflowRun", "id"),
    ("automation/scheduled-tasks", "ScheduledTask", "id"),
    ("integrations/connections", "IntegrationConnection", "id"),
    ("integrations/logs", "IntegrationLog", "id"),
    ("enterprise/resources", "EnterpriseRecord", "key"),
    ("enterprise/records", "EnterpriseRecord", "id"),
];

fn decode(value: &str) -> String {
    let mut bytes = Vec::with_capacity(value.len());
    let chars: Vec<char> = value.chars().collect();
    let mut index = 0;
    while index < chars.len() {
        match chars[index] {
            '+' => {
                bytes.push(b' ');
                index += 1;
            }
            '%' if index + 2 < chars.len() => {
                let hex: String = chars[index + 1..index + 3].iter().collect();
                if let Ok(byte) = u8::from_str_radix(&hex, 16) {
                    bytes.push(byte);
                    index += 3;
                } else {
                    bytes.push(b'%');
                    index += 1;
                }
            }
            character => {
                let mut buffer = [0; 4];
                bytes.extend_from_slice(character.encode_utf8(&mut buffer).as_bytes());
                index += 1;
            }
        }
    }
    String::from_utf8_lossy(&bytes).into_owned()
}

struct Resource {
    table: &'static str,
    id_column: &'static str,
    consumed: usize,
    extra_filter: Option<(&'static str, String)>,
}

fn resolve(segments: &[&str]) -> Option<Resource> {
    // Dynamic menu subresources: /api/menu-items/:id/schedules|branch-prices
    if segments.len() >= 3 && segments[0] == "menu-items" {
        let (table, suffix) = match segments[2] {
            "schedules" => ("MenuAvailabilitySchedule", "menuItemId"),
            "branch-prices" => ("BranchMenuPrice", "menuItemId"),
            _ => ("", ""),
        };
        if !table.is_empty() {
            return Some(Resource {
                table,
                id_column: "id",
                consumed: 3,
                extra_filter: Some((suffix, segments[1].to_string())),
            });
        }
    }
    // Dynamic enterprise resources: /api/enterprise/resources/:key
    if segments.len() >= 3 && segments[0] == "enterprise" && segments[1] == "resources" {
        return Some(Resource {
            table: "EnterpriseRecord",
            id_column: "id",
            consumed: 3,
            extra_filter: Some(("key", segments[2].to_string())),
        });
    }

    let mut best: Option<Resource> = None;
    for (prefix, table, id_column) in RESOURCES {
        let parts: Vec<&str> = prefix.split('/').collect();
        if parts.len() <= segments.len() && parts.iter().zip(segments).all(|(a, b)| a == b) {
            let consumed = parts.len();
            if best
                .as_ref()
                .is_none_or(|current| consumed > current.consumed)
            {
                best = Some(Resource {
                    table,
                    id_column,
                    consumed,
                    extra_filter: None,
                });
            }
        }
    }
    best
}

async fn column_types(pool: &sqlx::PgPool, table: &str) -> Result<Vec<(String, String)>> {
    let rows = sqlx::query(
        "SELECT column_name, data_type FROM information_schema.columns WHERE table_name = $1",
    )
    .bind(table)
    .fetch_all(pool)
    .await
    .map_err(AppError::Db)?;
    Ok(rows
        .into_iter()
        .map(|row| (row.get::<String, _>(0), row.get::<String, _>(1)))
        .collect())
}

fn bind_value<'a>(
    query: sqlx::query::Query<'a, sqlx::Postgres, sqlx::postgres::PgArguments>,
    value: &Value,
    data_type: &str,
) -> sqlx::query::Query<'a, sqlx::Postgres, sqlx::postgres::PgArguments> {
    match data_type {
        "boolean" => query.bind(value.as_bool().unwrap_or(false)),
        "integer" | "bigint" | "smallint" => query.bind(value.as_i64().unwrap_or(0)),
        "numeric" | "double precision" | "real" => query.bind(value.as_f64().unwrap_or(0.0)),
        "json" | "jsonb" => query.bind(sqlx::types::Json(value.clone())),
        "timestamp without time zone" | "timestamp with time zone" | "date" => {
            query.bind(value.as_str().unwrap_or("").to_string())
        }
        _ => query.bind(value.as_str().unwrap_or(&value.to_string()).to_string()),
    }
}

async fn list(state: &AppState, resource: &Resource, query: &[(String, String)]) -> Result<Value> {
    let columns = column_types(&state.pool, resource.table).await?;
    let names: Vec<&str> = columns.iter().map(|(name, _)| name.as_str()).collect();
    let mut conditions = Vec::new();
    let mut values: Vec<String> = Vec::new();

    if let Some((column, value)) = &resource.extra_filter {
        values.push(value.clone());
        conditions.push(format!("\"{column}\" = ${}", values.len()));
    }
    for (key, value) in query {
        let column = match key.as_str() {
            "branchId" | "status" | "ingredientId" | "customerId" | "supplierId" | "tableId"
            | "userId" | "roleId" | "menuItemId" | "floorId" | "key" | "entity" | "provider" => {
                key.as_str()
            }
            "from" if names.contains(&"createdAt") => "createdAt",
            "to" if names.contains(&"createdAt") => "createdAt",
            _ => "",
        };
        if column.is_empty() || !names.contains(&column) {
            continue;
        }
        values.push(value.clone());
        let operator = match key.as_str() {
            "from" => ">=",
            "to" => "<=",
            _ => "=",
        };
        conditions.push(format!("\"{column}\" {operator} ${}", values.len()));
    }
    if let Some((_, value)) = query.iter().find(|(key, _)| key == "search") {
        if names.contains(&"name") {
            values.push(value.clone());
            conditions.push(format!("\"name\" ILIKE '%' || ${} || '%'", values.len()));
        }
    }
    if names.contains(&"deletedAt") {
        conditions.push("\"deletedAt\" IS NULL".to_string());
    }

    let where_sql = if conditions.is_empty() {
        String::new()
    } else {
        format!(" WHERE {}", conditions.join(" AND "))
    };
    let order = if names.contains(&"createdAt") {
        " ORDER BY \"createdAt\" DESC NULLS LAST"
    } else {
        ""
    };
    let sql = format!(
        "SELECT row_to_json(t) AS value FROM (SELECT * FROM \"{}\"{} {} LIMIT 500) AS t",
        resource.table, where_sql, order
    );
    let mut statement = sqlx::query(&sql);
    for value in values {
        statement = statement.bind(value);
    }
    let rows = statement
        .fetch_all(&state.pool)
        .await
        .map_err(AppError::Db)?;
    Ok(Value::Array(
        rows.into_iter()
            .map(|row| row.get::<Value, _>("value"))
            .collect(),
    ))
}

async fn fetch_one(state: &AppState, resource: &Resource, id: &str) -> Result<Value> {
    let sql = format!(
        "SELECT row_to_json(t) AS value FROM (SELECT * FROM \"{}\" WHERE \"{}\" = $1) AS t",
        resource.table, resource.id_column
    );
    let row = sqlx::query(&sql)
        .bind(id)
        .fetch_optional(&state.pool)
        .await
        .map_err(AppError::Db)?
        .ok_or(AppError::NotFound)?;
    Ok(row.get("value"))
}

async fn write(
    state: &AppState,
    resource: &Resource,
    method: &Method,
    id: Option<&str>,
    body: Value,
) -> Result<Value> {
    let columns = column_types(&state.pool, resource.table).await?;
    let types: std::collections::HashMap<String, String> = columns.into_iter().collect();
    let mut object = body.as_object().cloned().unwrap_or_default();

    if method == Method::POST && !object.contains_key("id") && types.contains_key("id") {
        object.insert("id".to_string(), json!(Uuid::new_v4().to_string()));
    }
    for timestamp in ["createdAt", "updatedAt"] {
        if types.contains_key(timestamp) && !object.contains_key(timestamp) {
            object.insert(timestamp.to_string(), json!("NOW()"));
        }
    }
    // Remove timestamp markers; SQL sets them from the database clock.
    for timestamp in ["createdAt", "updatedAt"] {
        if object.get(timestamp).and_then(Value::as_str) == Some("NOW()") {
            object.remove(timestamp);
        }
    }

    let pairs: Vec<(String, Value)> = object
        .into_iter()
        .filter(|(key, _)| types.contains_key(key))
        .filter(|(key, _)| !matches!(key.as_str(), "createdAt" | "updatedAt"))
        .collect();

    let result = if method == Method::POST {
        let mut names: Vec<String> = pairs.iter().map(|(key, _)| key.clone()).collect();
        let now = chrono::Utc::now().naive_utc();
        let mut timestamps = Vec::new();
        for timestamp in ["createdAt", "updatedAt"] {
            if types.contains_key(timestamp) && !names.iter().any(|name| name == timestamp) {
                names.push(timestamp.to_string());
                timestamps.push(now);
            }
        }
        let placeholders: Vec<String> = (1..=names.len()).map(|n| format!("${n}")).collect();
        let sql = format!(
            "WITH ins AS (INSERT INTO \"{}\" ({}) VALUES ({}) RETURNING *) SELECT row_to_json(t) AS value FROM ins t",
            resource.table,
            names.iter().map(|name| format!("\"{name}\"")).collect::<Vec<_>>().join(", "),
            placeholders.join(", ")
        );
        let mut statement = sqlx::query(&sql);
        for (key, value) in &pairs {
            statement = bind_value(statement, value, &types[key]);
        }
        for timestamp in timestamps {
            statement = statement.bind(timestamp);
        }
        Some(
            statement
                .fetch_one(&state.pool)
                .await
                .map_err(AppError::Db)?,
        )
    } else {
        let id = id.ok_or(AppError::BadRequest("Missing id".to_string()))?;
        if pairs.is_empty() {
            return fetch_one(state, resource, id).await;
        }
        let assignments: Vec<String> = pairs
            .iter()
            .enumerate()
            .map(|(index, (key, _))| format!("\"{key}\" = ${}", index + 1))
            .collect();
        let sql = format!(
            "WITH upd AS (UPDATE \"{}\" SET {} WHERE \"{}\" = ${} RETURNING *) SELECT row_to_json(t) AS value FROM upd t",
            resource.table,
            assignments.join(", "),
            resource.id_column,
            pairs.len() + 1
        );
        let mut statement = sqlx::query(&sql);
        for (key, value) in &pairs {
            statement = bind_value(statement, value, &types[key]);
        }
        statement = statement.bind(id.to_string());
        statement
            .fetch_optional(&state.pool)
            .await
            .map_err(AppError::Db)?
    };

    result
        .map(|row| row.get::<Value, _>("value"))
        .ok_or(AppError::NotFound)
}

pub async fn handle(State(state): State<Arc<AppState>>, req: Request) -> Response {
    // Nested routers strip the /api prefix before their fallback sees the path.
    let status = if req.method() == Method::POST {
        StatusCode::CREATED
    } else {
        StatusCode::OK
    };
    match dispatch(&state, req).await {
        Ok(value) => (status, axum::Json(value)).into_response(),
        Err(error) => error.into_response(),
    }
}

async fn dispatch(state: &AppState, req: Request) -> Result<Value> {
    let method = req.method().clone();
    let path = req.uri().path().trim_start_matches('/').to_string();
    let query: Vec<(String, String)> = req
        .uri()
        .query()
        .map(|raw| {
            raw.split('&')
                .filter_map(|pair| {
                    let (key, value) = pair.split_once('=')?;
                    Some((decode(key), decode(value)))
                })
                .collect()
        })
        .unwrap_or_default();
    let segments: Vec<&str> = path.split('/').filter(|part| !part.is_empty()).collect();
    let resource_segments: &[&str] = if segments.first().copied() == Some("api") {
        &segments[1..]
    } else {
        // Called as a fallback from a nested router such as /api/floors.
        &segments[..]
    };
    let resource = resolve(resource_segments).ok_or(AppError::NotFound)?;
    let rest = &resource_segments[resource.consumed..];

    // Audit rows and permission definitions are server-owned, never client-writable.
    if method != Method::GET && matches!(resource.table, "AuditLog" | "Permission") {
        return Err(AppError::Forbidden);
    }

    if method == Method::GET {
        if rest.is_empty() {
            return list(state, &resource, &query).await;
        }
        return fetch_one(state, &resource, rest[0]).await;
    }

    if method == Method::DELETE {
        let id = rest
            .first()
            .copied()
            .ok_or(AppError::BadRequest("Missing id".to_string()))?;
        let sql = if column_types(&state.pool, resource.table)
            .await?
            .iter()
            .any(|(name, _)| name == "deletedAt")
        {
            format!(
                "UPDATE \"{}\" SET \"deletedAt\" = NOW() WHERE \"{}\" = $1",
                resource.table, resource.id_column
            )
        } else {
            format!(
                "DELETE FROM \"{}\" WHERE \"{}\" = $1",
                resource.table, resource.id_column
            )
        };
        sqlx::query(&sql)
            .bind(id)
            .execute(&state.pool)
            .await
            .map_err(AppError::Db)?;
        return Ok(json!({ "removed": true }));
    }

    let bytes = axum::body::to_bytes(req.into_body(), usize::MAX)
        .await
        .map_err(|_| AppError::BadRequest("Invalid body".to_string()))?;
    let body: Value = serde_json::from_slice(&bytes)
        .map_err(|_| AppError::BadRequest("Invalid JSON".to_string()))?;
    let id = rest.first().copied();
    write(state, &resource, &method, id, body).await
}
