use axum::{
    extract::{Path, State},
    http::StatusCode,
    routing::get,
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
struct UpsertEntries {
    entries: Vec<Entry>,
}

#[derive(Deserialize)]
struct Entry {
    page_key: String,
    permission_key: String,
    #[serde(alias = "subject_type")]
    subject_type: String,
    #[serde(alias = "subjectId", alias = "subject_id")]
    subject_id: String,
    effect: String,
}

#[derive(Deserialize)]
struct SubjectRef {
    #[serde(rename = "subjectType", alias = "subject_type")]
    subject_type: String,
    #[serde(rename = "subjectId", alias = "subject_id")]
    subject_id: String,
}

#[derive(Deserialize)]
struct ResetBody {
    #[serde(rename = "subjectType", alias = "subject_type")]
    subject_type: String,
    #[serde(rename = "subjectId", alias = "subject_id")]
    subject_id: String,
}

#[derive(Deserialize)]
struct CopyBody {
    from: SubjectRef,
    to: SubjectRef,
    page_key: Option<String>,
}

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/", get(matrix).put(upsert))
        .route("/reset", axum::routing::post(reset))
        .route("/copy", axum::routing::post(copy_grants))
        .route("/:id", axum::routing::delete(remove))
}

async fn matrix(State(state): State<Arc<AppState>>) -> Result<Json<Value>> {
    let row = sqlx::query(
        r#"SELECT json_build_object(
            'pages', (SELECT COALESCE(json_agg(DISTINCT "pageKey" ORDER BY "pageKey"), '[]'::json) FROM "PageAccessGrant"),
            'actions', (SELECT COALESCE(json_agg(DISTINCT "permissionKey" ORDER BY "permissionKey"), '[]'::json) FROM "PageAccessGrant"),
            'subjects', json_build_object(
                'users', (SELECT COALESCE(json_agg(json_build_object(
                    'id', id, 'name', name, 'detail', COALESCE(email, ''), 'role', "roleId"
                ) ORDER BY name), '[]'::json) FROM "User"),
                'roles', (SELECT COALESCE(json_agg(json_build_object(
                    'id', id, 'name', name, 'detail', '', 'role', null
                ) ORDER BY name), '[]'::json) FROM "Role"),
                'branches', (SELECT COALESCE(json_agg(json_build_object(
                    'id', id, 'name', name, 'detail', COALESCE(code, ''), 'role', null
                ) ORDER BY name), '[]'::json) FROM "Branch")
            ),
            'permissions', (SELECT COALESCE(json_agg(json_build_object('key', "key", 'label', label) ORDER BY "key"), '[]'::json) FROM "Permission"),
            'grants', (SELECT COALESCE(json_agg(json_build_object(
                'id', id, 'pageKey', "pageKey", 'permissionKey', "permissionKey",
                'subjectType', "subjectType", 'subjectId', "subjectId",
                'effect', effect, 'createdAt', "createdAt"
            ) ORDER BY "createdAt" DESC), '[]'::json) FROM "PageAccessGrant")
        ) AS value"#,
    )
    .fetch_one(&state.pool)
    .await
    .map_err(AppError::Db)?;
    Ok(Json(row.get("value")))
}

fn validate_entry(entry: &Entry) -> Result<()> {
    if entry.page_key.trim().is_empty()
        || entry.permission_key.trim().is_empty()
        || entry.subject_id.trim().is_empty()
    {
        return Err(AppError::BadRequest("Page, permission and subject are required.".to_string()));
    }
    if !matches!(entry.effect.as_str(), "ALLOW" | "DENY") {
        return Err(AppError::BadRequest("Effect must be ALLOW or DENY.".to_string()));
    }
    if !matches!(entry.subject_type.as_str(), "USER" | "ROLE" | "BRANCH") {
        return Err(AppError::BadRequest("Subject type must be USER, ROLE or BRANCH.".to_string()));
    }
    Ok(())
}

async fn upsert(
    State(state): State<Arc<AppState>>,
    Json(req): Json<UpsertEntries>,
) -> Result<Json<Value>> {
    for entry in &req.entries {
        validate_entry(entry)?;
    }
    let mut tx = state.pool.begin().await.map_err(AppError::Db)?;
    for entry in &req.entries {
        sqlx::query(
            r#"INSERT INTO "PageAccessGrant"
                 (id, "pageKey", "permissionKey", "subjectType", "subjectId", effect, "createdAt", "updatedAt")
               VALUES ($1,$2,$3,$4,$5,$6,NOW(),NOW())
               ON CONFLICT ("pageKey", "permissionKey", "subjectType", "subjectId")
               DO UPDATE SET effect = EXCLUDED.effect, "updatedAt" = NOW()"#,
        )
        .bind(Uuid::new_v4().to_string())
        .bind(entry.page_key.trim())
        .bind(entry.permission_key.trim())
        .bind(entry.subject_type.as_str())
        .bind(entry.subject_id.trim())
        .bind(entry.effect.as_str())
        .execute(&mut *tx)
        .await
        .map_err(AppError::Db)?;
    }
    tx.commit().await.map_err(AppError::Db)?;
    Ok(Json(json!({ "saved": req.entries.len() })))
}

async fn remove(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<StatusCode> {
    let result = sqlx::query(r#"DELETE FROM "PageAccessGrant" WHERE id = $1"#)
        .bind(&id)
        .execute(&state.pool)
        .await
        .map_err(AppError::Db)?;
    if result.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn reset(
    State(state): State<Arc<AppState>>,
    Json(req): Json<ResetBody>,
) -> Result<Json<Value>> {
    if !matches!(req.subject_type.as_str(), "USER" | "ROLE" | "BRANCH") {
        return Err(AppError::BadRequest("Invalid subject type.".to_string()));
    }
    let result = sqlx::query(
        r#"DELETE FROM "PageAccessGrant" WHERE "subjectType" = $1 AND "subjectId" = $2"#,
    )
    .bind(req.subject_type.as_str())
    .bind(req.subject_id.trim())
    .execute(&state.pool)
    .await
    .map_err(AppError::Db)?;
    Ok(Json(json!({ "removed": result.rows_affected() })))
}

async fn copy_grants(
    State(state): State<Arc<AppState>>,
    Json(req): Json<CopyBody>,
) -> Result<Json<Value>> {
    let mut tx = state.pool.begin().await.map_err(AppError::Db)?;
    let rows = sqlx::query(
        r#"SELECT "pageKey", "permissionKey", effect FROM "PageAccessGrant"
           WHERE "subjectType" = $1 AND "subjectId" = $2 AND ($3 = '' OR "pageKey" = $3)"#,
    )
    .bind(req.from.subject_type.as_str())
    .bind(req.from.subject_id.trim())
    .bind(req.page_key.as_deref().unwrap_or(""))
    .fetch_all(&mut *tx)
    .await
    .map_err(AppError::Db)?;
    let mut copied = 0;
    for row in rows {
        let page_key: String = row.get("pageKey");
        let permission_key: String = row.get("permissionKey");
        let effect: String = row.get("effect");
        sqlx::query(
            r#"INSERT INTO "PageAccessGrant"
                 (id, "pageKey", "permissionKey", "subjectType", "subjectId", effect, "createdAt", "updatedAt")
               VALUES ($1,$2,$3,$4,$5,$6,NOW(),NOW())
               ON CONFLICT ("pageKey", "permissionKey", "subjectType", "subjectId")
               DO UPDATE SET effect = EXCLUDED.effect, "updatedAt" = NOW()"#,
        )
        .bind(Uuid::new_v4().to_string())
        .bind(&page_key)
        .bind(&permission_key)
        .bind(req.to.subject_type.as_str())
        .bind(req.to.subject_id.trim())
        .bind(&effect)
        .execute(&mut *tx)
        .await
        .map_err(AppError::Db)?;
        copied += 1;
    }
    tx.commit().await.map_err(AppError::Db)?;
    Ok(Json(json!({ "copied": copied })))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(effect: &str, subject_type: &str) -> Entry {
        Entry {
            page_key: "orders".to_string(),
            permission_key: "orders.view".to_string(),
            subject_type: subject_type.to_string(),
            subject_id: "u1".to_string(),
            effect: effect.to_string(),
        }
    }

    #[test]
    fn validates_page_access_entries() {
        assert!(validate_entry(&entry("ALLOW", "USER")).is_ok());
        assert!(validate_entry(&entry("MAYBE", "USER")).is_err());
        assert!(validate_entry(&entry("ALLOW", "GUEST")).is_err());
    }
}
