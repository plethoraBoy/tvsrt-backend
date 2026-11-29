use axum::{
    extract::{Query, State},
    routing::get,
    Json, Router,
};
use serde::Deserialize;
use serde_json::Value;
use sqlx::Row;
use std::sync::Arc;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Default, Deserialize)]
struct AuditFilters {
    #[serde(default)]
    user_id: String,
    #[serde(default)]
    action: String,
    #[serde(default)]
    entity: String,
    #[serde(default)]
    search: String,
    #[serde(default)]
    from: String,
    #[serde(default)]
    to: String,
    #[serde(default = "default_limit")]
    limit: i64,
    #[serde(default)]
    offset: i64,
}

fn default_limit() -> i64 {
    100
}

/// Audit rows are written only by trusted server handlers; clients can read them.
pub fn router() -> Router<Arc<AppState>> {
    Router::new().route("/", get(list))
}

async fn list(
    State(state): State<Arc<AppState>>,
    Query(filters): Query<AuditFilters>,
) -> Result<Json<Vec<Value>>> {
    let limit = filters.limit.clamp(1, 500);
    let offset = filters.offset.max(0);
    let rows = sqlx::query(
        r#"SELECT json_build_object(
                'id', id, 'userId', "userId", 'action', action, 'entity', entity,
                'entityId', "entityId", 'details', details, 'createdAt', "createdAt"
           ) AS value
           FROM "AuditLog"
           WHERE ($1 = '' OR "userId" = $1)
             AND ($2 = '' OR action = $2)
             AND ($3 = '' OR entity = $3)
             AND ($4 = '' OR action ILIKE '%' || $4 || '%' OR entity ILIKE '%' || $4 || '%'
                          OR COALESCE("entityId", '') ILIKE '%' || $4 || '%')
             AND ($5 = '' OR "createdAt" >= $5::timestamp)
             AND ($6 = '' OR "createdAt" <= $6::timestamp)
           ORDER BY "createdAt" DESC, id DESC LIMIT $7 OFFSET $8"#,
    )
    .bind(&filters.user_id)
    .bind(&filters.action)
    .bind(&filters.entity)
    .bind(&filters.search)
    .bind(&filters.from)
    .bind(&filters.to)
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.pool)
    .await
    .map_err(AppError::Db)?;
    Ok(Json(rows.into_iter().map(|row| row.get("value")).collect()))
}
