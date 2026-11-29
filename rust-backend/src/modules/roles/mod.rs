use axum::{
    extract::{Extension, Path, State},
    routing::get,
    Json, Router,
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::{audit, AppState, CurrentUser};
use crate::errors::{AppError, Result};

#[derive(Deserialize)]
struct CreateRole {
    name: String,
}

#[derive(Deserialize)]
struct PermissionUpdate {
    #[serde(alias = "permissionKeys", alias = "permissions")]
    keys: Vec<String>,
}

#[derive(Serialize)]
struct RoleDto {
    id: String,
    name: String,
}

pub fn router() -> Router<Arc<AppState>> {
    Router::new().route("/", get(list).post(create)).route(
        "/:id/permissions",
        get(role_permissions).put(set_permissions),
    )
}

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<RoleDto>>> {
    let rows = sqlx::query("SELECT id, name FROM \"Role\" ORDER BY name ASC")
        .fetch_all(&state.pool)
        .await
        .map_err(AppError::Db)?;
    let items = rows
        .into_iter()
        .map(|r| RoleDto {
            id: r.get("id"),
            name: r.get("name"),
        })
        .collect();
    Ok(Json(items))
}

async fn create(
    State(state): State<Arc<AppState>>,
    Extension(actor): Extension<CurrentUser>,
    Json(req): Json<CreateRole>,
) -> Result<Json<RoleDto>> {
    let id = Uuid::new_v4().to_string();
    sqlx::query(
        "INSERT INTO \"Role\" (id, name, \"createdAt\", \"updatedAt\") VALUES ($1,$2,NOW(),NOW())",
    )
    .bind(&id)
    .bind(&req.name)
    .execute(&state.pool)
    .await
    .map_err(AppError::Db)?;
    audit::record(
        &state.pool,
        Some(&actor.0),
        "CREATE",
        "Role",
        Some(&id),
        None,
    )
    .await
    .map_err(AppError::Db)?;
    Ok(Json(RoleDto { id, name: req.name }))
}

async fn role_permissions(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<Vec<String>>> {
    let rows = sqlx::query(
        r#"SELECT p."key" FROM "Permission" p
           JOIN "RolePermission" rp ON rp."permissionId" = p.id
           WHERE rp."roleId" = $1 ORDER BY p."key""#,
    )
    .bind(&id)
    .fetch_all(&state.pool)
    .await
    .map_err(AppError::Db)?;
    Ok(Json(rows.into_iter().map(|row| row.get("key")).collect()))
}

async fn set_permissions(
    State(state): State<Arc<AppState>>,
    Extension(actor): Extension<CurrentUser>,
    Path(id): Path<String>,
    Json(req): Json<PermissionUpdate>,
) -> Result<Json<serde_json::Value>> {
    let mut tx = state.pool.begin().await.map_err(AppError::Db)?;
    let exists: bool = sqlx::query_scalar(r#"SELECT EXISTS(SELECT 1 FROM "Role" WHERE id = $1)"#)
        .bind(&id)
        .fetch_one(&mut *tx)
        .await
        .map_err(AppError::Db)?;
    if !exists {
        return Err(AppError::NotFound);
    }
    sqlx::query(r#"DELETE FROM "RolePermission" WHERE "roleId" = $1"#)
        .bind(&id)
        .execute(&mut *tx)
        .await
        .map_err(AppError::Db)?;
    for key in &req.keys {
        let permission_id: Option<String> =
            sqlx::query_scalar(r#"SELECT id FROM "Permission" WHERE "key" = $1"#)
                .bind(key)
                .fetch_optional(&mut *tx)
                .await
                .map_err(AppError::Db)?;
        let permission_id = permission_id
            .ok_or_else(|| AppError::BadRequest(format!("Unknown permission: {key}")))?;
        sqlx::query(r#"INSERT INTO "RolePermission" ("roleId", "permissionId") VALUES ($1,$2)"#)
            .bind(&id)
            .bind(&permission_id)
            .execute(&mut *tx)
            .await
            .map_err(AppError::Db)?;
    }
    tx.commit().await.map_err(AppError::Db)?;
    audit::record(
        &state.pool,
        Some(&actor.0),
        "UPDATE",
        "Role",
        Some(&id),
        Some(json!({ "permissionKeys": req.keys })),
    )
    .await
    .map_err(AppError::Db)?;
    Ok(Json(json!({ "roleId": id, "permissionKeys": req.keys })))
}
