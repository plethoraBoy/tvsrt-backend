use axum::{
    extract::{Path, State},
    http::StatusCode,
    routing::get,
    Json, Router,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Deserialize)]
struct CreatePlan {
    code: String,
    name: String,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    price_minor: i64,
    #[serde(default = "default_interval")]
    interval: String,
}

fn default_interval() -> String {
    "MONTHLY".to_string()
}

#[derive(Deserialize)]
struct CreateTenant {
    slug: String,
    name: String,
    billing_email: Option<String>,
}

#[derive(Deserialize)]
struct PlanFeatures {
    features: Vec<PlanFeatureInput>,
}

#[derive(Deserialize, Serialize)]
struct PlanFeatureInput {
    #[serde(rename = "featureKey", alias = "feature_key")]
    feature_key: String,
    #[serde(rename = "limitValue", alias = "limit_value")]
    limit_value: Option<i64>,
}

#[derive(Deserialize)]
struct SubscriptionInput {
    plan_id: String,
}

#[derive(Deserialize)]
struct DeviceInput {
    device_id: String,
    label: Option<String>,
}

pub fn plans_router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/", get(list_plans).post(create_plan))
        .route("/:id/features", axum::routing::put(set_plan_features))
        .fallback(crate::modules::generic::handle)
}

pub fn tenants_router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/", get(list_tenants).post(create_tenant))
        .route("/:id/subscription", axum::routing::put(set_subscription))
        .route("/:id/devices", axum::routing::post(register_device))
        .fallback(crate::modules::generic::handle)
}

async fn list_plans(State(state): State<Arc<AppState>>) -> Result<Json<Vec<Value>>> {
    let rows = sqlx::query(
        r#"SELECT json_build_object(
               'id', p.id, 'code', p.code, 'name', p.name, 'description', p.description,
               'priceMinor', p."priceMinor", 'interval', p.interval, 'active', p.active,
               'features', (SELECT COALESCE(json_agg(json_build_object(
                   'featureKey', pf."featureKey", 'limitValue', pf."limitValue"
               )), '[]'::json) FROM "PlanFeature" pf WHERE pf."planId" = p.id)
           ) AS value FROM "Plan" p ORDER BY p.name"#,
    )
    .fetch_all(&state.pool)
    .await
    .map_err(AppError::Db)?;
    Ok(Json(rows.into_iter().map(|row| row.get("value")).collect()))
}

async fn create_plan(
    State(state): State<Arc<AppState>>,
    Json(req): Json<CreatePlan>,
) -> Result<(StatusCode, Json<Value>)> {
    let code = req.code.trim().to_uppercase();
    if code.is_empty() || req.name.trim().is_empty() {
        return Err(AppError::BadRequest("Plan code and name are required.".to_string()));
    }
    let duplicate: bool = sqlx::query_scalar(r#"SELECT EXISTS(SELECT 1 FROM "Plan" WHERE code = $1)"#)
        .bind(&code)
        .fetch_one(&state.pool)
        .await
        .map_err(AppError::Db)?;
    if duplicate {
        return Err(AppError::BadRequest("A plan with that code already exists.".to_string()));
    }
    let id = Uuid::new_v4().to_string();
    sqlx::query(
        r#"INSERT INTO "Plan" (id, code, name, description, "priceMinor", interval, active)
           VALUES ($1,$2,$3,$4,$5,$6,true)"#,
    )
    .bind(&id)
    .bind(&code)
    .bind(req.name.trim())
    .bind(req.description.as_deref().map(str::trim).filter(|value| !value.is_empty()))
    .bind(req.price_minor)
    .bind(req.interval.trim())
    .execute(&state.pool)
    .await
    .map_err(AppError::Db)?;
    Ok((StatusCode::CREATED, Json(json!({ "id": id, "code": code, "name": req.name }))))
}

async fn set_plan_features(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(req): Json<PlanFeatures>,
) -> Result<Json<Value>> {
    let mut tx = state.pool.begin().await.map_err(AppError::Db)?;
    let exists: bool = sqlx::query_scalar(r#"SELECT EXISTS(SELECT 1 FROM "Plan" WHERE id = $1)"#)
        .bind(&id)
        .fetch_one(&mut *tx)
        .await
        .map_err(AppError::Db)?;
    if !exists {
        return Err(AppError::NotFound);
    }
    sqlx::query(r#"DELETE FROM "PlanFeature" WHERE "planId" = $1"#)
        .bind(&id)
        .execute(&mut *tx)
        .await
        .map_err(AppError::Db)?;
    for feature in &req.features {
        let key = feature.feature_key.trim();
        if key.is_empty() {
            return Err(AppError::BadRequest("Feature key is required.".to_string()));
        }
        sqlx::query(
            r#"INSERT INTO "PlanFeature" (id, "planId", "featureKey", "limitValue")
               VALUES ($1,$2,$3,$4)"#,
        )
        .bind(Uuid::new_v4().to_string())
        .bind(&id)
        .bind(key)
        .bind(feature.limit_value)
        .execute(&mut *tx)
        .await
        .map_err(AppError::Db)?;
    }
    tx.commit().await.map_err(AppError::Db)?;
    Ok(Json(json!({ "planId": id, "features": req.features })))
}

async fn list_tenants(State(state): State<Arc<AppState>>) -> Result<Json<Vec<Value>>> {
    let rows = sqlx::query(
        r#"SELECT json_build_object(
               'id', t.id, 'slug', t.slug, 'name', t.name, 'status', t.status,
               'subscriptions', (SELECT COALESCE(json_agg(json_build_object(
                   'id', s.id, 'status', s.status, 'currentPeriodEnd', s."currentPeriodEnd",
                   'plan', (SELECT json_build_object('id', p.id, 'name', p.name, 'code', p.code)
                            FROM "Plan" p WHERE p.id = s."planId")
               )), '[]'::json) FROM "Subscription" s WHERE s."tenantId" = t.id),
               'devices', (SELECT COALESCE(json_agg(json_build_object(
                   'id', d.id, 'deviceId', d."deviceId", 'label', d.label,
                   'role', d.role, 'active', d.active, 'lastSeenAt', d."lastSeenAt"
               )), '[]'::json) FROM "RegisteredDevice" d WHERE d."tenantId" = t.id)
           ) AS value FROM "Tenant" t ORDER BY t.name"#,
    )
    .fetch_all(&state.pool)
    .await
    .map_err(AppError::Db)?;
    Ok(Json(rows.into_iter().map(|row| row.get("value")).collect()))
}

async fn create_tenant(
    State(state): State<Arc<AppState>>,
    Json(req): Json<CreateTenant>,
) -> Result<(StatusCode, Json<Value>)> {
    if req.slug.trim().is_empty() || req.name.trim().is_empty() {
        return Err(AppError::BadRequest("Tenant slug and name are required.".to_string()));
    }
    let duplicate: bool =
        sqlx::query_scalar(r#"SELECT EXISTS(SELECT 1 FROM "Tenant" WHERE slug = $1)"#)
            .bind(req.slug.trim())
            .fetch_one(&state.pool)
            .await
            .map_err(AppError::Db)?;
    if duplicate {
        return Err(AppError::BadRequest("A tenant with that slug already exists.".to_string()));
    }
    let id = Uuid::new_v4().to_string();
    sqlx::query(
        r#"INSERT INTO "Tenant" (id, slug, name, "billingEmail")
           VALUES ($1,$2,$3,$4)"#,
    )
    .bind(&id)
    .bind(req.slug.trim())
    .bind(req.name.trim())
    .bind(req.billing_email.as_deref().map(str::trim).filter(|value| !value.is_empty()))
    .execute(&state.pool)
    .await
    .map_err(AppError::Db)?;
    Ok((StatusCode::CREATED, Json(json!({ "id": id, "slug": req.slug, "name": req.name }))))
}

async fn set_subscription(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(req): Json<SubscriptionInput>,
) -> Result<Json<Value>> {
    let mut tx = state.pool.begin().await.map_err(AppError::Db)?;
    let tenant: bool = sqlx::query_scalar(r#"SELECT EXISTS(SELECT 1 FROM "Tenant" WHERE id = $1)"#)
        .bind(&id)
        .fetch_one(&mut *tx)
        .await
        .map_err(AppError::Db)?;
    let plan: bool = sqlx::query_scalar(r#"SELECT EXISTS(SELECT 1 FROM "Plan" WHERE id = $1)"#)
        .bind(&req.plan_id)
        .fetch_one(&mut *tx)
        .await
        .map_err(AppError::Db)?;
    if !tenant || !plan {
        return Err(AppError::BadRequest("Unknown tenant or plan.".to_string()));
    }
    sqlx::query(r#"UPDATE "Subscription" SET status = 'CANCELLED' WHERE "tenantId" = $1"#)
        .bind(&id)
        .execute(&mut *tx)
        .await
        .map_err(AppError::Db)?;
    let sub_id = Uuid::new_v4().to_string();
    sqlx::query(
        r#"INSERT INTO "Subscription" (id, "tenantId", "planId", status, "currentPeriodStart")
           VALUES ($1,$2,$3,'ACTIVE',NOW())"#,
    )
    .bind(&sub_id)
    .bind(&id)
    .bind(&req.plan_id)
    .execute(&mut *tx)
    .await
    .map_err(AppError::Db)?;
    tx.commit().await.map_err(AppError::Db)?;
    Ok(Json(json!({ "id": sub_id, "tenantId": id, "planId": req.plan_id, "status": "ACTIVE" })))
}

async fn register_device(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(req): Json<DeviceInput>,
) -> Result<(StatusCode, Json<Value>)> {
    let tenant: bool = sqlx::query_scalar(r#"SELECT EXISTS(SELECT 1 FROM "Tenant" WHERE id = $1)"#)
        .bind(&id)
        .fetch_one(&state.pool)
        .await
        .map_err(AppError::Db)?;
    if !tenant {
        return Err(AppError::NotFound);
    }
    if req.device_id.trim().is_empty() {
        return Err(AppError::BadRequest("Device ID is required.".to_string()));
    }
    let device_id = Uuid::new_v4().to_string();
    sqlx::query(
        r#"INSERT INTO "RegisteredDevice" (id, "tenantId", "deviceId", label, role)
           VALUES ($1,$2,$3,$4,'CASHIER')"#,
    )
    .bind(&device_id)
    .bind(&id)
    .bind(req.device_id.trim())
    .bind(req.label.as_deref().map(str::trim).filter(|value| !value.is_empty()))
    .execute(&state.pool)
    .await
    .map_err(AppError::Db)?;
    Ok((
        StatusCode::CREATED,
        Json(json!({ "id": device_id, "deviceId": req.device_id, "tenantId": id })),
    ))
}
