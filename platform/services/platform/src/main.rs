use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    routing::get,
    Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};
use skyview_common::ApiError;
use sqlx::{PgPool, Row};
use std::{collections::HashMap, net::SocketAddr, sync::Arc, time::Duration};
use uuid::Uuid;

#[derive(Clone)]
struct AppState {
    pool: PgPool,
}

#[derive(Deserialize)]
struct Entry {
    #[serde(alias = "pageKey", alias = "page_key")]
    page_key: String,
    #[serde(alias = "permissionKey", alias = "permission_key")]
    permission_key: String,
    #[serde(alias = "subjectType", alias = "subject_type")]
    subject_type: String,
    #[serde(alias = "subjectId", alias = "subject_id")]
    subject_id: String,
    effect: String,
}
#[derive(Deserialize)]
struct Entries {
    entries: Vec<Entry>,
}
#[derive(Deserialize)]
struct SubjectRef {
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
#[derive(Deserialize)]
struct PlanInput {
    code: String,
    name: String,
}
#[derive(Deserialize)]
struct TenantInput {
    slug: String,
    name: String,
}
#[derive(Deserialize)]
struct SubscriptionInput {
    #[serde(alias = "planId")]
    plan_id: String,
}
#[derive(Deserialize)]
struct DeviceInput {
    #[serde(alias = "deviceId")]
    device_id: String,
    label: Option<String>,
}

async fn audit_logs(
    State(state): State<Arc<AppState>>,
    Query(query): Query<HashMap<String, String>>,
) -> Result<Json<Vec<Value>>, ApiError> {
    let action = query.get("action").cloned().unwrap_or_default();
    let entity = query.get("entity").cloned().unwrap_or_default();
    let rows = sqlx::query(
        r#"SELECT json_build_object('id',id,'userId',"userId",'action',action,'entity',entity,
               'entityId',"entityId",'details',details,'createdAt',"createdAt") AS value
           FROM "AuditLog" WHERE ($1='' OR action=$1) AND ($2='' OR entity=$2)
           ORDER BY "createdAt" DESC LIMIT 200"#,
    )
    .bind(&action)
    .bind(&entity)
    .fetch_all(&state.pool)
    .await
    .map_err(|error| {
        tracing::error!(error=%error,"audit list failed");
        ApiError::Internal
    })?;
    Ok(Json(rows.into_iter().map(|r| r.get("value")).collect()))
}

async fn page_access_matrix(State(state): State<Arc<AppState>>) -> Result<Json<Value>, ApiError> {
    let row = sqlx::query(
        r#"SELECT json_build_object(
            'permissions', (SELECT COALESCE(json_agg(json_build_object('key',"key",'label',label)),'[]'::json) FROM "Permission"),
            'subjects', json_build_object(
                'users', (SELECT COALESCE(json_agg(json_build_object('id',id,'name',name,'detail',COALESCE(email,''))),'[]'::json) FROM "User"),
                'roles', (SELECT COALESCE(json_agg(json_build_object('id',id,'name',name,'detail','')),'[]'::json) FROM "Role"),
                'branches', (SELECT COALESCE(json_agg(json_build_object('id',id,'name',name,'detail',COALESCE(code,''))),'[]'::json) FROM "Branch")
            ),
            'grants', (SELECT COALESCE(json_agg(json_build_object('id',id,'pageKey',"pageKey",'permissionKey',"permissionKey",'subjectType',"subjectType",'subjectId',"subjectId",'effect',effect)),'[]'::json) FROM "PageAccessGrant")
        ) AS value"#,
    )
    .fetch_one(&state.pool).await.map_err(|_| ApiError::Internal)?;
    Ok(Json(row.get("value")))
}

async fn page_access_upsert(
    State(state): State<Arc<AppState>>,
    Json(req): Json<Entries>,
) -> Result<Json<Value>, ApiError> {
    for entry in &req.entries {
        if !matches!(entry.effect.as_str(), "ALLOW" | "DENY") {
            return Err(ApiError::BadRequest(
                "Effect must be ALLOW or DENY".to_string(),
            ));
        }
    }
    let mut tx = state.pool.begin().await.map_err(|_| ApiError::Internal)?;
    for entry in &req.entries {
        sqlx::query(r#"INSERT INTO "PageAccessGrant" (id,"pageKey","permissionKey","subjectType","subjectId",effect,"createdAt","updatedAt")
            VALUES ($1,$2,$3,$4,$5,$6,NOW(),NOW())
            ON CONFLICT ("pageKey","permissionKey","subjectType","subjectId") DO UPDATE SET effect=EXCLUDED.effect,"updatedAt"=NOW()"#)
            .bind(Uuid::new_v4().to_string()).bind(&entry.page_key).bind(&entry.permission_key)
            .bind(&entry.subject_type).bind(&entry.subject_id).bind(&entry.effect)
            .execute(&mut *tx).await.map_err(|_| ApiError::Internal)?;
    }
    tx.commit().await.map_err(|_| ApiError::Internal)?;
    Ok(Json(json!({ "saved": req.entries.len() })))
}

async fn page_access_reset(
    State(state): State<Arc<AppState>>,
    Json(req): Json<SubjectRef>,
) -> Result<Json<Value>, ApiError> {
    let r =
        sqlx::query(r#"DELETE FROM "PageAccessGrant" WHERE "subjectType"=$1 AND "subjectId"=$2"#)
            .bind(&req.subject_type)
            .bind(&req.subject_id)
            .execute(&state.pool)
            .await
            .map_err(|_| ApiError::Internal)?;
    Ok(Json(json!({ "removed": r.rows_affected() })))
}

async fn page_access_copy(
    State(state): State<Arc<AppState>>,
    Json(req): Json<CopyBody>,
) -> Result<Json<Value>, ApiError> {
    let mut tx = state.pool.begin().await.map_err(|_| ApiError::Internal)?;
    let rows = sqlx::query(r#"SELECT "pageKey","permissionKey",effect FROM "PageAccessGrant" WHERE "subjectType"=$1 AND "subjectId"=$2 AND ($3='' OR "pageKey"=$3)"#)
        .bind(&req.from.subject_type).bind(&req.from.subject_id).bind(req.page_key.as_deref().unwrap_or(""))
        .fetch_all(&mut *tx).await.map_err(|_| ApiError::Internal)?;
    let mut copied = 0;
    for row in rows {
        let page: String = row.get("pageKey");
        let permission: String = row.get("permissionKey");
        let effect: String = row.get("effect");
        sqlx::query(r#"INSERT INTO "PageAccessGrant" (id,"pageKey","permissionKey","subjectType","subjectId",effect,"createdAt","updatedAt")
            VALUES ($1,$2,$3,$4,$5,$6,NOW(),NOW())
            ON CONFLICT ("pageKey","permissionKey","subjectType","subjectId") DO UPDATE SET effect=EXCLUDED.effect,"updatedAt"=NOW()"#)
            .bind(Uuid::new_v4().to_string()).bind(&page).bind(&permission)
            .bind(&req.to.subject_type).bind(&req.to.subject_id).bind(&effect)
            .execute(&mut *tx).await.map_err(|_| ApiError::Internal)?;
        copied += 1;
    }
    tx.commit().await.map_err(|_| ApiError::Internal)?;
    Ok(Json(json!({ "copied": copied })))
}

async fn page_access_delete(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    let r = sqlx::query(r#"DELETE FROM "PageAccessGrant" WHERE id=$1"#)
        .bind(&id)
        .execute(&state.pool)
        .await
        .map_err(|_| ApiError::Internal)?;
    if r.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn list_plans(State(state): State<Arc<AppState>>) -> Result<Json<Vec<Value>>, ApiError> {
    let rows = sqlx::query(r#"SELECT json_build_object('id',id,'code',code,'name',name,'priceMinor',"priceMinor",'active',active) AS value FROM "Plan" ORDER BY name"#)
        .fetch_all(&state.pool).await.map_err(|_| ApiError::Internal)?;
    Ok(Json(rows.into_iter().map(|r| r.get("value")).collect()))
}

async fn create_plan(
    State(state): State<Arc<AppState>>,
    Json(req): Json<PlanInput>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    if req.code.trim().is_empty() || req.name.trim().is_empty() {
        return Err(ApiError::BadRequest("Code and name required".to_string()));
    }
    let id = Uuid::new_v4().to_string();
    sqlx::query(r#"INSERT INTO "Plan" (id,code,name,"priceMinor",active,"createdAt","updatedAt") VALUES ($1,$2,$3,0,true,NOW(),NOW())"#)
        .bind(&id).bind(req.code.trim().to_uppercase()).bind(req.name.trim())
        .execute(&state.pool).await.map_err(|_| ApiError::Internal)?;
    Ok((
        StatusCode::CREATED,
        Json(json!({ "id": id, "code": req.code })),
    ))
}

async fn list_tenants(State(state): State<Arc<AppState>>) -> Result<Json<Vec<Value>>, ApiError> {
    let rows = sqlx::query(r#"SELECT json_build_object('id',id,'slug',slug,'name',name,'status',status) AS value FROM "Tenant" ORDER BY name"#)
        .fetch_all(&state.pool).await.map_err(|_| ApiError::Internal)?;
    Ok(Json(rows.into_iter().map(|r| r.get("value")).collect()))
}

async fn create_tenant(
    State(state): State<Arc<AppState>>,
    Json(req): Json<TenantInput>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    if req.slug.trim().is_empty() || req.name.trim().is_empty() {
        return Err(ApiError::BadRequest("Slug and name required".to_string()));
    }
    let id = Uuid::new_v4().to_string();
    sqlx::query(r#"INSERT INTO "Tenant" (id,slug,name,status,"createdAt","updatedAt") VALUES ($1,$2,$3,'ACTIVE',NOW(),NOW())"#)
        .bind(&id).bind(req.slug.trim()).bind(req.name.trim()).execute(&state.pool).await.map_err(|_| ApiError::Internal)?;
    Ok((
        StatusCode::CREATED,
        Json(json!({ "id": id, "slug": req.slug })),
    ))
}

async fn set_subscription(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(req): Json<SubscriptionInput>,
) -> Result<Json<Value>, ApiError> {
    let mut tx = state.pool.begin().await.map_err(|_| ApiError::Internal)?;
    sqlx::query(r#"UPDATE "Subscription" SET status='CANCELLED' WHERE "tenantId"=$1"#)
        .bind(&id)
        .execute(&mut *tx)
        .await
        .map_err(|_| ApiError::Internal)?;
    let sid = Uuid::new_v4().to_string();
    sqlx::query(r#"INSERT INTO "Subscription" (id,"tenantId","planId",status,"currentPeriodStart","createdAt","updatedAt") VALUES ($1,$2,$3,'ACTIVE',NOW(),NOW(),NOW())"#)
        .bind(&sid).bind(&id).bind(&req.plan_id).execute(&mut *tx).await.map_err(|_| ApiError::Internal)?;
    tx.commit().await.map_err(|_| ApiError::Internal)?;
    Ok(Json(json!({ "id": sid, "status": "ACTIVE" })))
}

async fn register_device(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(req): Json<DeviceInput>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    if req.device_id.trim().is_empty() {
        return Err(ApiError::BadRequest("Device ID required".to_string()));
    }
    let did = Uuid::new_v4().to_string();
    sqlx::query(r#"INSERT INTO "RegisteredDevice" (id,"tenantId","deviceId",label,role,"createdAt","updatedAt") VALUES ($1,$2,$3,$4,'CASHIER',NOW(),NOW())"#)
        .bind(&did).bind(&id).bind(req.device_id.trim()).bind(req.label)
        .execute(&state.pool).await.map_err(|_| ApiError::Internal)?;
    Ok((StatusCode::CREATED, Json(json!({ "id": did }))))
}

async fn enterprise_records(
    State(state): State<Arc<AppState>>,
) -> Result<Json<Vec<Value>>, ApiError> {
    let rows = sqlx::query(r#"SELECT json_build_object('id',id,'key',key,'name',name,'status',status,'payload',payload) AS value FROM "EnterpriseRecord" ORDER BY name LIMIT 100"#)
        .fetch_all(&state.pool).await.map_err(|_| ApiError::Internal)?;
    Ok(Json(rows.into_iter().map(|r| r.get("value")).collect()))
}

async fn automation_rules(
    State(state): State<Arc<AppState>>,
) -> Result<Json<Vec<Value>>, ApiError> {
    let rows = sqlx::query(r#"SELECT json_build_object('id',id,'name',name,'trigger',trigger,'enabled',enabled) AS value FROM "WorkflowRule" ORDER BY name"#)
        .fetch_all(&state.pool).await.map_err(|_| ApiError::Internal)?;
    Ok(Json(rows.into_iter().map(|r| r.get("value")).collect()))
}

fn app(state: Arc<AppState>) -> Router {
    Router::new()
        .route(
            "/health",
            get(|| async { Json(json!({"status":"ok","service":"platform"})) }),
        )
        .route("/ready", get(|| async { Json(json!({"ready":true})) }))
        .route("/api/v1/audit", get(audit_logs))
        .route(
            "/api/v1/page-access",
            get(page_access_matrix).put(page_access_upsert),
        )
        .route(
            "/api/v1/page-access/reset",
            axum::routing::post(page_access_reset),
        )
        .route(
            "/api/v1/page-access/copy",
            axum::routing::post(page_access_copy),
        )
        .route(
            "/api/v1/page-access/:id",
            axum::routing::delete(page_access_delete),
        )
        .route("/api/v1/plans", get(list_plans).post(create_plan))
        .route("/api/v1/tenants", get(list_tenants).post(create_tenant))
        .route(
            "/api/v1/tenants/:id/subscription",
            axum::routing::put(set_subscription),
        )
        .route(
            "/api/v1/tenants/:id/devices",
            axum::routing::post(register_device),
        )
        .route("/api/v1/subscriptions/tenants", get(list_tenants))
        .route("/api/v1/enterprise/records", get(enterprise_records))
        .route("/api/v1/automation/rules", get(automation_rules))
        .with_state(state)
}

#[tokio::main]
async fn main() {
    skyview_observability::init("platform-service");
    let url = std::env::var("DATABASE_URL").expect("DATABASE_URL required");
    let pool = sqlx::postgres::PgPoolOptions::new()
        .max_connections(3)
        .acquire_timeout(Duration::from_secs(30))
        .connect_lazy(&url)
        .expect("invalid DATABASE_URL");
    let state = Arc::new(AppState { pool });
    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(8012);
    let listener = tokio::net::TcpListener::bind(SocketAddr::from(([0, 0, 0, 0], port)))
        .await
        .expect("failed to bind");
    tracing::info!(port, "platform service listening");
    axum::serve(listener, app(state))
        .with_graceful_shutdown(shutdown())
        .await
        .expect("platform service failed");
}

async fn shutdown() {
    let _ = tokio::signal::ctrl_c().await;
}
