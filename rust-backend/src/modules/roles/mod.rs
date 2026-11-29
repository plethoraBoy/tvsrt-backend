use axum::{
    extract::{Extension, Path, State},
    http::StatusCode,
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
    description: Option<String>,
}

#[derive(Deserialize)]
struct UpdateRole {
    name: Option<String>,
    description: Option<String>,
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

const ROLE_JSON: &str = r#"json_build_object(
    'id', r.id, 'name', r.name, 'description', r.description,
    'rolePerms', (SELECT COALESCE(json_agg(json_build_object(
        'permission', json_build_object('id', p.id, 'key', p."key", 'label', p.label)
    )), '[]'::json)
        FROM "RolePermission" rp JOIN "Permission" p ON p.id = rp."permissionId"
        WHERE rp."roleId" = r.id)
)"#;

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/", get(list).post(create))
        .route("/:id", get(get_one).put(update).delete(remove))
        .route("/:id/permissions", get(role_permissions).put(set_permissions))
}

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<serde_json::Value>>> {
    let rows = sqlx::query(&format!(
        r#"SELECT {ROLE_JSON} AS value FROM "Role" r ORDER BY r.name ASC"#
    ))
    .fetch_all(&state.pool)
    .await
    .map_err(AppError::Db)?;
    Ok(Json(rows.into_iter().map(|row| row.get("value")).collect()))
}

async fn get_one(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>> {
    let row = sqlx::query(&format!(
        r#"SELECT {ROLE_JSON} AS value FROM "Role" r WHERE r.id = $1"#
    ))
    .bind(&id)
    .fetch_optional(&state.pool)
    .await
    .map_err(AppError::Db)?
    .ok_or(AppError::NotFound)?;
    Ok(Json(row.get("value")))
}

async fn create(
    State(state): State<Arc<AppState>>,
    Extension(actor): Extension<CurrentUser>,
    Json(req): Json<CreateRole>,
) -> Result<(StatusCode, Json<RoleDto>)> {
    let name = req.name.trim();
    if name.is_empty() {
        return Err(AppError::BadRequest("Role name is required.".to_string()));
    }
    let duplicate: bool = sqlx::query_scalar(r#"SELECT EXISTS(SELECT 1 FROM "Role" WHERE name = $1)"#)
        .bind(name)
        .fetch_one(&state.pool)
        .await
        .map_err(AppError::Db)?;
    if duplicate {
        return Err(AppError::BadRequest("A role with that name already exists.".to_string()));
    }
    let id = Uuid::new_v4().to_string();
    sqlx::query(
        r#"INSERT INTO "Role" (id, name, description, "createdAt", "updatedAt")
           VALUES ($1,$2,$3,NOW(),NOW())"#,
    )
    .bind(&id)
    .bind(name)
    .bind(req.description.as_deref().map(str::trim).filter(|value| !value.is_empty()))
    .execute(&state.pool)
    .await
    .map_err(AppError::Db)?;
    audit::record(&state.pool, Some(&actor.0), "CREATE", "Role", Some(&id), None)
        .await
        .map_err(AppError::Db)?;
    Ok((StatusCode::CREATED, Json(RoleDto { id, name: name.to_string() })))
}

async fn update(
    State(state): State<Arc<AppState>>,
    Extension(actor): Extension<CurrentUser>,
    Path(id): Path<String>,
    Json(req): Json<UpdateRole>,
) -> Result<Json<serde_json::Value>> {
    let name = req.name.as_deref().map(str::trim).filter(|value| !value.is_empty());
    if req.name.is_some() && name.is_none() {
        return Err(AppError::BadRequest("Role name is required.".to_string()));
    }
    if let Some(candidate) = name {
        let duplicate: bool = sqlx::query_scalar(
            r#"SELECT EXISTS(SELECT 1 FROM "Role" WHERE name = $1 AND id <> $2)"#,
        )
        .bind(candidate)
        .bind(&id)
        .fetch_one(&state.pool)
        .await
        .map_err(AppError::Db)?;
        if duplicate {
            return Err(AppError::BadRequest("A role with that name already exists.".to_string()));
        }
    }
    let result = sqlx::query(
        r#"UPDATE "Role" SET name = COALESCE($1, name),
           description = COALESCE($2, description), "updatedAt" = NOW() WHERE id = $3"#,
    )
    .bind(name)
    .bind(req.description.as_deref().map(str::trim))
    .bind(&id)
    .execute(&state.pool)
    .await
    .map_err(AppError::Db)?;
    if result.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    audit::record(&state.pool, Some(&actor.0), "UPDATE", "Role", Some(&id), None)
        .await
        .map_err(AppError::Db)?;
    get_one(State(state), Path(id)).await
}

async fn remove(
    State(state): State<Arc<AppState>>,
    Extension(actor): Extension<CurrentUser>,
    Path(id): Path<String>,
) -> Result<StatusCode> {
    if id == "role_superadmin_001" || id == "role-super-admin" {
        return Err(AppError::BadRequest("The Super Admin role cannot be deleted.".to_string()));
    }
    let mut tx = state.pool.begin().await.map_err(AppError::Db)?;
    let users: i64 = sqlx::query_scalar(r#"SELECT COUNT(*) FROM "User" WHERE "roleId" = $1"#)
        .bind(&id)
        .fetch_one(&mut *tx)
        .await
        .map_err(AppError::Db)?;
    if users > 0 {
        return Err(AppError::BadRequest(format!(
            "Role is assigned to {users} user(s); reassign them before deleting."
        )));
    }
    sqlx::query(r#"DELETE FROM "RolePermission" WHERE "roleId" = $1"#)
        .bind(&id)
        .execute(&mut *tx)
        .await
        .map_err(AppError::Db)?;
    let result = sqlx::query(r#"DELETE FROM "Role" WHERE id = $1"#)
        .bind(&id)
        .execute(&mut *tx)
        .await
        .map_err(AppError::Db)?;
    if result.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    tx.commit().await.map_err(AppError::Db)?;
    audit::record(&state.pool, Some(&actor.0), "DELETE", "Role", Some(&id), None)
        .await
        .map_err(AppError::Db)?;
    Ok(StatusCode::NO_CONTENT)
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
