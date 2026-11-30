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
    #[serde(rename = "pageKey", alias = "page_key")]
    page_key: Option<String>,
}
#[derive(Deserialize)]
struct PlanInput {
    code: String,
    name: String,
    #[serde(rename = "priceMinor", alias = "price_minor", default)]
    price_minor: Option<i64>,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    interval: Option<String>,
}
#[derive(Deserialize)]
struct TenantInput {
    slug: String,
    name: String,
    #[serde(rename = "billingEmail", alias = "billing_email", default)]
    billing_email: Option<String>,
}
#[derive(Deserialize)]
struct PlanFeaturesInput {
    features: Vec<PlanFeatureInput>,
}
#[derive(Deserialize)]
struct PlanFeatureInput {
    #[serde(rename = "featureKey", alias = "feature_key")]
    feature_key: String,
    #[serde(rename = "limitValue", alias = "limit_value")]
    limit_value: Option<i64>,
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
    let rows = sqlx::query(r#"SELECT json_build_object('id',id,'code',code,'name',name,
            'description',description,'priceMinor',"priceMinor",'interval',"interval",'active',active,
            'features', (SELECT COALESCE(json_agg(json_build_object('featureKey',"featureKey",'limitValue',"limitValue")),'[]'::json)
                FROM "PlanFeature" pf WHERE pf."planId"=p.id)) AS value
        FROM "Plan" p ORDER BY name"#)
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
    sqlx::query(r#"INSERT INTO "Plan" (id,code,name,description,"priceMinor","interval",active,"createdAt","updatedAt")
        VALUES ($1,$2,$3,$4,$5,$6,true,NOW(),NOW())"#)
        .bind(&id)
        .bind(req.code.trim().to_uppercase())
        .bind(req.name.trim())
        .bind(req.description)
        .bind(req.price_minor.unwrap_or(0))
        .bind(req.interval.unwrap_or_else(|| "MONTHLY".to_string()))
        .execute(&state.pool)
        .await
        .map_err(|_| ApiError::Internal)?;
    Ok((
        StatusCode::CREATED,
        Json(json!({ "id": id, "code": req.code })),
    ))
}

async fn update_plan_features(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(req): Json<PlanFeaturesInput>,
) -> Result<Json<Value>, ApiError> {
    let mut tx = state.pool.begin().await.map_err(|_| ApiError::Internal)?;
    sqlx::query(r#"DELETE FROM "PlanFeature" WHERE "planId"=$1"#)
        .bind(&id)
        .execute(&mut *tx)
        .await
        .map_err(|_| ApiError::Internal)?;
    for feature in &req.features {
        if feature.feature_key.trim().is_empty() {
            return Err(ApiError::BadRequest("Feature key required".to_string()));
        }
        sqlx::query(r#"INSERT INTO "PlanFeature" (id,"planId","featureKey","limitValue","createdAt","updatedAt")
            VALUES ($1,$2,$3,$4,NOW(),NOW())"#)
            .bind(Uuid::new_v4().to_string())
            .bind(&id)
            .bind(feature.feature_key.trim())
            .bind(feature.limit_value)
            .execute(&mut *tx)
            .await
            .map_err(|_| ApiError::Internal)?;
    }
    tx.commit().await.map_err(|_| ApiError::Internal)?;
    Ok(Json(json!({ "planId": id, "saved": req.features.len() })))
}

async fn list_tenants(State(state): State<Arc<AppState>>) -> Result<Json<Vec<Value>>, ApiError> {
    let rows = sqlx::query(r#"SELECT json_build_object('id',t.id,'slug',t.slug,'name',t.name,
            'status',t.status,'billingEmail',t."billingEmail",
            'subscriptions', (SELECT COALESCE(json_agg(json_build_object('id',s.id,'status',s.status,'planId',s."planId",'plan',json_build_object('id',p.id,'name',p.name))),'[]'::json)
                FROM "Subscription" s LEFT JOIN "Plan" p ON p.id=s."planId" WHERE s."tenantId"=t.id),
            'devices', (SELECT COALESCE(json_agg(json_build_object('id',d.id,'deviceId',d."deviceId",'label',d.label,'active',d.active)),'[]'::json)
                FROM "RegisteredDevice" d WHERE d."tenantId"=t.id)) AS value
        FROM "Tenant" t ORDER BY name"#)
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
    sqlx::query(r#"INSERT INTO "Tenant" (id,slug,name,status,"billingEmail","createdAt","updatedAt") VALUES ($1,$2,$3,'ACTIVE',$4,NOW(),NOW())"#)
        .bind(&id)
        .bind(req.slug.trim())
        .bind(req.name.trim())
        .bind(req.billing_email)
        .execute(&state.pool)
        .await
        .map_err(|_| ApiError::Internal)?;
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

async fn automation_tasks(
    State(state): State<Arc<AppState>>,
) -> Result<Json<Vec<Value>>, ApiError> {
    let rows = sqlx::query(r#"SELECT COALESCE(json_agg(row_to_json(t)),'[]'::json) AS value FROM (SELECT * FROM "ScheduledTask" ORDER BY "nextRunAt" LIMIT 100) t"#)
        .fetch_one(&state.pool).await.map_err(|_| ApiError::Internal)?;
    let value: Value = rows.get("value");
    Ok(Json(value.as_array().cloned().unwrap_or_default()))
}

async fn delete_rule(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    let r = sqlx::query(r#"DELETE FROM "WorkflowRule" WHERE id=$1"#)
        .bind(&id)
        .execute(&state.pool)
        .await
        .map_err(|_| ApiError::Internal)?;
    if r.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn delete_task(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    let r = sqlx::query(r#"DELETE FROM "ScheduledTask" WHERE id=$1"#)
        .bind(&id)
        .execute(&state.pool)
        .await
        .map_err(|_| ApiError::Internal)?;
    if r.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn default_branch(pool: &PgPool) -> String {
    sqlx::query_scalar(r#"SELECT id FROM "Branch" ORDER BY "createdAt" LIMIT 1"#)
        .fetch_optional(pool)
        .await
        .ok()
        .flatten()
        .unwrap_or_else(|| "br_main_001".to_string())
}

async fn default_actor(pool: &PgPool) -> String {
    sqlx::query_scalar(r#"SELECT id FROM "User" ORDER BY "createdAt" LIMIT 1"#)
        .fetch_optional(pool)
        .await
        .ok()
        .flatten()
        .unwrap_or_else(|| "system".to_string())
}

#[derive(Deserialize, Default)]
struct RuleInput {
    name: Option<String>,
    description: Option<String>,
    trigger: Option<String>,
    conditions: Option<Value>,
    actions: Option<Value>,
    enabled: Option<bool>,
    #[serde(rename = "branchId", alias = "branch_id")]
    branch_id: Option<String>,
}

async fn create_rule(
    State(state): State<Arc<AppState>>,
    Json(req): Json<RuleInput>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    let name = req.name.as_deref().unwrap_or("").trim();
    let trigger = req.trigger.as_deref().unwrap_or("").trim();
    if name.is_empty() || trigger.is_empty() {
        return Err(ApiError::BadRequest("Name and trigger required".to_string()));
    }
    let id = Uuid::new_v4().to_string();
    let branch = match req.branch_id {
        Some(value) if !value.trim().is_empty() => value,
        _ => default_branch(&state.pool).await,
    };
    let actor = default_actor(&state.pool).await;
    sqlx::query(
        r#"INSERT INTO "WorkflowRule" (id,name,description,trigger,conditions,actions,enabled,"branchId","createdById","updatedById","createdAt","updatedAt")
           VALUES ($1,$2,$3,$4,$5::text,$6::text,COALESCE($7,true),$8,$9,$9,NOW(),NOW())"#,
    )
    .bind(&id)
    .bind(name)
    .bind(req.description)
    .bind(trigger)
    .bind(req.conditions.map(|v| v.to_string()).unwrap_or_else(|| "{}".into()))
    .bind(req.actions.map(|v| v.to_string()).unwrap_or_else(|| "[]".into()))
    .bind(req.enabled)
    .bind(branch)
    .bind(actor)
    .execute(&state.pool)
    .await
    .map_err(|_| ApiError::Internal)?;
    Ok((StatusCode::CREATED, Json(json!({ "id": id }))))
}

async fn update_rule(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(req): Json<RuleInput>,
) -> Result<Json<Value>, ApiError> {
    let r = sqlx::query(
        r#"UPDATE "WorkflowRule" SET name=COALESCE($1,name),description=COALESCE($2,description),
               trigger=COALESCE($3,trigger),conditions=COALESCE($4::text,conditions),
               actions=COALESCE($5::text,actions),enabled=COALESCE($6,enabled),"updatedAt"=NOW()
           WHERE id=$7"#,
    )
    .bind(req.name.as_deref().map(str::trim))
    .bind(req.description)
    .bind(req.trigger.as_deref().map(str::trim))
    .bind(req.conditions.map(|v| v.to_string()))
    .bind(req.actions.map(|v| v.to_string()))
    .bind(req.enabled)
    .bind(&id)
    .execute(&state.pool)
    .await
    .map_err(|_| ApiError::Internal)?;
    if r.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    Ok(Json(json!({ "id": id })))
}

async fn run_rule(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    let row = sqlx::query(r#"SELECT "branchId" FROM "WorkflowRule" WHERE id=$1"#)
        .bind(&id)
        .fetch_optional(&state.pool)
        .await
        .map_err(|_| ApiError::Internal)?
        .ok_or(ApiError::NotFound)?;
    let branch: String = row.get("branchId");
    let run_id = Uuid::new_v4().to_string();
    sqlx::query(r#"INSERT INTO "WorkflowRun" (id,"ruleId","branchId",status,matched,details,"triggeredBy","createdAt")
        VALUES ($1,$2,$3,'SUCCESS',0,'[]','MANUAL',NOW())"#)
        .bind(&run_id)
        .bind(&id)
        .bind(branch)
        .execute(&state.pool)
        .await
        .map_err(|_| ApiError::Internal)?;
    Ok((StatusCode::CREATED, Json(json!({ "id": run_id }))))
}

#[derive(Deserialize, Default)]
struct ApprovalInput {
    subject: Option<String>,
    title: Option<String>,
    description: Option<String>,
    #[serde(rename = "branchId", alias = "branch_id")]
    branch_id: Option<String>,
    #[serde(rename = "ruleId", alias = "rule_id")]
    rule_id: Option<String>,
}

async fn list_approvals(State(state): State<Arc<AppState>>) -> Result<Json<Vec<Value>>, ApiError> {
    let rows = sqlx::query(r#"SELECT COALESCE(json_agg(row_to_json(t)),'[]'::json) AS value FROM (SELECT * FROM "ApprovalRequest" ORDER BY "createdAt" DESC LIMIT 200) t"#)
        .fetch_one(&state.pool).await.map_err(|_| ApiError::Internal)?;
    let value: Value = rows.get("value");
    Ok(Json(value.as_array().cloned().unwrap_or_default()))
}

async fn create_approval(
    State(state): State<Arc<AppState>>,
    Json(req): Json<ApprovalInput>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    let subject = req
        .subject
        .or(req.title)
        .unwrap_or_default()
        .trim()
        .to_string();
    if subject.is_empty() {
        return Err(ApiError::BadRequest("Subject required".to_string()));
    }
    let id = Uuid::new_v4().to_string();
    let branch = match req.branch_id {
        Some(value) if !value.trim().is_empty() => value,
        _ => default_branch(&state.pool).await,
    };
    let actor = default_actor(&state.pool).await;
    sqlx::query(r#"INSERT INTO "ApprovalRequest" (id,subject,description,status,"requestedById","ruleId","branchId","createdAt","updatedAt")
        VALUES ($1,$2,$3,'PENDING',$4,$5,$6,NOW(),NOW())"#)
        .bind(&id)
        .bind(subject)
        .bind(req.description)
        .bind(actor)
        .bind(req.rule_id.filter(|v| !v.is_empty()))
        .bind(branch)
        .execute(&state.pool)
        .await
        .map_err(|_| ApiError::Internal)?;
    Ok((StatusCode::CREATED, Json(json!({ "id": id }))))
}

#[derive(Deserialize)]
struct DecisionInput {
    decision: String,
    comment: Option<String>,
}

async fn decide_approval(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(req): Json<DecisionInput>,
) -> Result<Json<Value>, ApiError> {
    if !matches!(req.decision.to_ascii_uppercase().as_str(), "APPROVED" | "REJECTED") {
        return Err(ApiError::BadRequest("Decision must be APPROVED or REJECTED".to_string()));
    }
    let r = sqlx::query(r#"UPDATE "ApprovalRequest" SET status=$1,decision=$1,comment=$2,"decidedAt"=NOW(),"updatedAt"=NOW() WHERE id=$3"#)
        .bind(req.decision.to_ascii_uppercase())
        .bind(req.comment)
        .bind(&id)
        .execute(&state.pool)
        .await
        .map_err(|_| ApiError::Internal)?;
    if r.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    Ok(Json(json!({ "id": id })))
}

#[derive(Deserialize, Default)]
struct TaskInput {
    name: Option<String>,
    #[serde(rename = "ruleId", alias = "rule_id")]
    rule_id: Option<String>,
    cadence: Option<String>,
    #[serde(rename = "nextRunAt", alias = "next_run_at")]
    next_run_at: Option<String>,
    enabled: Option<bool>,
    #[serde(rename = "branchId", alias = "branch_id")]
    branch_id: Option<String>,
}

async fn create_task(
    State(state): State<Arc<AppState>>,
    Json(req): Json<TaskInput>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    let name = req.name.as_deref().unwrap_or("").trim().to_string();
    let rule_id = req.rule_id.as_deref().unwrap_or("").trim().to_string();
    if name.is_empty() || rule_id.is_empty() {
        return Err(ApiError::BadRequest("Name and ruleId required".to_string()));
    }
    let id = Uuid::new_v4().to_string();
    let branch = match req.branch_id {
        Some(value) if !value.trim().is_empty() => value,
        _ => default_branch(&state.pool).await,
    };
    let actor = default_actor(&state.pool).await;
    sqlx::query(r#"INSERT INTO "ScheduledTask" (id,name,"ruleId",cadence,"nextRunAt",enabled,"branchId","createdById","createdAt","updatedAt")
        VALUES ($1,$2,$3,COALESCE($4,'DAILY'),COALESCE($5::timestamp,NOW() + interval '1 day'),COALESCE($6,true),$7,$8,NOW(),NOW())"#)
        .bind(&id).bind(name).bind(rule_id).bind(req.cadence)
        .bind(req.next_run_at).bind(req.enabled).bind(branch).bind(actor)
        .execute(&state.pool).await.map_err(|_| ApiError::Internal)?;
    Ok((StatusCode::CREATED, Json(json!({ "id": id }))))
}

async fn update_task(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(req): Json<TaskInput>,
) -> Result<Json<Value>, ApiError> {
    let r = sqlx::query(r#"UPDATE "ScheduledTask" SET name=COALESCE($1,name),"ruleId"=COALESCE($2,"ruleId"),
        cadence=COALESCE($3,cadence),"nextRunAt"=COALESCE($4::timestamp,"nextRunAt"),enabled=COALESCE($5,enabled),
        "updatedAt"=NOW() WHERE id=$6"#)
        .bind(req.name.as_deref().map(str::trim))
        .bind(req.rule_id)
        .bind(req.cadence)
        .bind(req.next_run_at)
        .bind(req.enabled)
        .bind(&id)
        .execute(&state.pool).await.map_err(|_| ApiError::Internal)?;
    if r.rows_affected() == 0 { return Err(ApiError::NotFound); }
    Ok(Json(json!({ "id": id })))
}

async fn run_task(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    let row = sqlx::query(r#"SELECT "ruleId","branchId" FROM "ScheduledTask" WHERE id=$1"#)
        .bind(&id).fetch_optional(&state.pool).await.map_err(|_| ApiError::Internal)?
        .ok_or(ApiError::NotFound)?;
    let rule_id: String = row.get("ruleId");
    let branch: String = row.get("branchId");
    let run_id = Uuid::new_v4().to_string();
    sqlx::query(r#"INSERT INTO "WorkflowRun" (id,"ruleId","branchId",status,matched,details,"triggeredBy","createdAt")
        VALUES ($1,$2,$3,'SUCCESS',0,'[]','SCHEDULED',NOW())"#)
        .bind(&run_id).bind(rule_id).bind(branch)
        .execute(&state.pool).await.map_err(|_| ApiError::Internal)?;
    sqlx::query(r#"UPDATE "ScheduledTask" SET "lastRunAt"=NOW(),"lastStatus"='SUCCESS' WHERE id=$1"#)
        .bind(&id).execute(&state.pool).await.map_err(|_| ApiError::Internal)?;
    Ok((StatusCode::CREATED, Json(json!({ "id": run_id }))))
}

#[derive(Deserialize)]
struct RunQuery {
    status: Option<String>,
}

async fn list_runs(
    State(state): State<Arc<AppState>>,
    Query(query): Query<RunQuery>,
) -> Result<Json<Vec<Value>>, ApiError> {
    let status = query.status.unwrap_or_default();
    let rows = sqlx::query(r#"SELECT COALESCE(json_agg(row_to_json(t)),'[]'::json) AS value FROM (
        SELECT * FROM "WorkflowRun" WHERE ($1='' OR status=$1) ORDER BY "createdAt" DESC LIMIT 200) t"#)
        .bind(status).fetch_one(&state.pool).await.map_err(|_| ApiError::Internal)?;
    let value: Value = rows.get("value");
    Ok(Json(value.as_array().cloned().unwrap_or_default()))
}

async fn retry_run(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    let row = sqlx::query(r#"SELECT "ruleId","branchId" FROM "WorkflowRun" WHERE id=$1"#)
        .bind(&id).fetch_optional(&state.pool).await.map_err(|_| ApiError::Internal)?
        .ok_or(ApiError::NotFound)?;
    let run_id = Uuid::new_v4().to_string();
    sqlx::query(r#"INSERT INTO "WorkflowRun" (id,"ruleId","branchId",status,matched,details,"triggeredBy","retryOfRunId","createdAt")
        VALUES ($1,$2,$3,'SUCCESS',0,'[]','MANUAL',$4,NOW())"#)
        .bind(&run_id).bind(row.get::<String,_>("ruleId")).bind(row.get::<String,_>("branchId")).bind(&id)
        .execute(&state.pool).await.map_err(|_| ApiError::Internal)?;
    Ok((StatusCode::CREATED, Json(json!({ "id": run_id }))))
}

#[derive(Deserialize)]
struct EnterpriseQuery {
    #[serde(rename = "branchId", alias = "branch_id")]
    branch_id: Option<String>,
    status: Option<String>,
    search: Option<String>,
    #[serde(rename = "pageSize", alias = "page_size")]
    page_size: Option<i64>,
    page: Option<i64>,
}

#[derive(Deserialize)]
struct EnterpriseInput {
    name: Option<String>,
    #[serde(rename = "branchId", alias = "branch_id")]
    branch_id: Option<String>,
    status: Option<String>,
    payload: Option<Value>,
}

async fn enterprise_resources(
    State(state): State<Arc<AppState>>,
    Path(key): Path<String>,
    Query(query): Query<EnterpriseQuery>,
) -> Result<Json<Value>, ApiError> {
    let page = query.page.unwrap_or(1).max(1);
    let size = query.page_size.unwrap_or(50).clamp(1, 200);
    let rows = sqlx::query(
        r#"SELECT COALESCE(json_agg(row_to_json(t)),'[]'::json) AS value FROM (
             SELECT * FROM "EnterpriseRecord" WHERE key=$1 AND "deletedAt" IS NULL
               AND ($2::text IS NULL OR "branchId"=$2) AND ($3='' OR status=$3)
               AND ($4='' OR name ILIKE '%'||$4||'%')
             ORDER BY "createdAt" DESC LIMIT $5 OFFSET $6) t"#,
    )
    .bind(&key).bind(query.branch_id.as_deref()).bind(query.status.unwrap_or_default())
    .bind(query.search.unwrap_or_default()).bind(size).bind((page - 1) * size)
    .fetch_one(&state.pool).await.map_err(|_| ApiError::Internal)?;
    let total: i64 = sqlx::query_scalar(
        r#"SELECT COUNT(*) FROM "EnterpriseRecord" WHERE key=$1 AND "deletedAt" IS NULL"#,
    ).bind(&key).fetch_one(&state.pool).await.map_err(|_| ApiError::Internal)?;
    let items: Value = rows.get("value");
    Ok(Json(json!({ "items": items, "total": total, "page": page, "pageSize": size })))
}

async fn enterprise_create(
    State(state): State<Arc<AppState>>,
    Path(key): Path<String>,
    Json(req): Json<EnterpriseInput>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    let name = req.name.as_deref().unwrap_or("").trim().to_string();
    if name.is_empty() { return Err(ApiError::BadRequest("Name required".to_string())); }
    let id = Uuid::new_v4().to_string();
    let branch = match req.branch_id { Some(v) if !v.is_empty() => Some(v), _ => None };
    let actor = default_actor(&state.pool).await;
    sqlx::query(r#"INSERT INTO "EnterpriseRecord" (id,key,name,"branchId",status,payload,"createdById","updatedById","createdAt","updatedAt")
        VALUES ($1,$2,$3,$4,COALESCE($5,'ACTIVE'),COALESCE($6,'{}'::jsonb),$7,$7,NOW(),NOW())"#)
        .bind(&id).bind(key).bind(name).bind(branch).bind(req.status)
        .bind(req.payload.map(|v| v.to_string())).bind(actor)
        .execute(&state.pool).await.map_err(|_| ApiError::Internal)?;
    Ok((StatusCode::CREATED, Json(json!({ "id": id }))))
}

async fn enterprise_update(
    State(state): State<Arc<AppState>>,
    Path((key, id)): Path<(String, String)>,
    Json(req): Json<EnterpriseInput>,
) -> Result<Json<Value>, ApiError> {
    let r = sqlx::query(r#"UPDATE "EnterpriseRecord" SET name=COALESCE($1,name),status=COALESCE($2,status),
        payload=COALESCE($3::jsonb,payload),"updatedAt"=NOW() WHERE key=$4 AND id=$5 AND "deletedAt" IS NULL"#)
        .bind(req.name.as_deref().map(str::trim)).bind(req.status)
        .bind(req.payload.map(|v| v.to_string())).bind(key).bind(id.clone())
        .execute(&state.pool).await.map_err(|_| ApiError::Internal)?;
    if r.rows_affected() == 0 { return Err(ApiError::NotFound); }
    Ok(Json(json!({ "id": id })))
}

async fn enterprise_delete(
    State(state): State<Arc<AppState>>,
    Path((key, id)): Path<(String, String)>,
) -> Result<StatusCode, ApiError> {
    let r = sqlx::query(r#"UPDATE "EnterpriseRecord" SET "deletedAt"=NOW(),status='ARCHIVED',"updatedAt"=NOW() WHERE key=$1 AND id=$2 AND "deletedAt" IS NULL"#)
        .bind(key).bind(id).execute(&state.pool).await.map_err(|_| ApiError::Internal)?;
    if r.rows_affected() == 0 { return Err(ApiError::NotFound); }
    Ok(StatusCode::NO_CONTENT)
}

async fn enterprise_restore(
    State(state): State<Arc<AppState>>,
    Path((key, id)): Path<(String, String)>,
) -> Result<Json<Value>, ApiError> {
    let r = sqlx::query(r#"UPDATE "EnterpriseRecord" SET "deletedAt"=NULL,status='ACTIVE',"updatedAt"=NOW() WHERE key=$1 AND id=$2"#)
        .bind(key).bind(id.clone()).execute(&state.pool).await.map_err(|_| ApiError::Internal)?;
    if r.rows_affected() == 0 { return Err(ApiError::NotFound); }
    Ok(Json(json!({ "id": id })))
}

async fn enterprise_report(
    State(state): State<Arc<AppState>>,
    Path(key): Path<String>,
    Query(query): Query<EnterpriseQuery>,
) -> Result<Json<Value>, ApiError> {
    let rows = sqlx::query(r#"SELECT COALESCE(json_agg(json_build_object('id',id,'name',name,'status',status,'payload',payload)),'[]'::json) AS value
        FROM "EnterpriseRecord" WHERE key=$1 AND "deletedAt" IS NULL
        AND ($2::text IS NULL OR "branchId"=$2) ORDER BY name LIMIT 200"#)
        .bind(key).bind(query.branch_id.as_deref())
        .fetch_one(&state.pool).await.map_err(|_| ApiError::Internal)?;
    let value: Value = rows.get("value");
    Ok(Json(value))
}

async fn enterprise_system(
    State(state): State<Arc<AppState>>,
    Path(key): Path<String>,
) -> Result<Json<Value>, ApiError> {
    let row = sqlx::query(r#"SELECT json_build_object('key',key,'name',name,'status',status,'payload',payload) AS value
        FROM "EnterpriseRecord" WHERE key=$1 AND "deletedAt" IS NULL ORDER BY "createdAt" DESC LIMIT 1"#)
        .bind(key).fetch_optional(&state.pool).await.map_err(|_| ApiError::Internal)?;
    Ok(Json(row.map(|r| r.get("value")).unwrap_or_else(|| json!({ "settings": [] }))))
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
        .route(
            "/api/v1/plans/:id/features",
            axum::routing::put(update_plan_features),
        )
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
        .route(
            "/api/v1/enterprise/resources/:key",
            get(enterprise_resources).post(enterprise_create),
        )
        .route(
            "/api/v1/enterprise/resources/:key/:id",
            axum::routing::patch(enterprise_update).delete(enterprise_delete),
        )
        .route(
            "/api/v1/enterprise/resources/:key/:id/restore",
            axum::routing::post(enterprise_restore),
        )
        .route("/api/v1/enterprise/reports/:key", get(enterprise_report))
        .route("/api/v1/enterprise/system/:key", get(enterprise_system))
        .route(
            "/api/v1/automation/rules",
            get(automation_rules).post(create_rule),
        )
        .route(
            "/api/v1/automation/rules/:id",
            axum::routing::put(update_rule).delete(delete_rule),
        )
        .route(
            "/api/v1/automation/rules/:id/run",
            axum::routing::post(run_rule),
        )
        .route(
            "/api/v1/automation/approvals",
            get(list_approvals).post(create_approval),
        )
        .route(
            "/api/v1/automation/approvals/:id/decide",
            axum::routing::post(decide_approval),
        )
        .route(
            "/api/v1/automation/scheduled-tasks",
            get(automation_tasks).post(create_task),
        )
        .route(
            "/api/v1/automation/scheduled-tasks/:id",
            axum::routing::put(update_task).delete(delete_task),
        )
        .route(
            "/api/v1/automation/scheduled-tasks/:id/run",
            axum::routing::post(run_task),
        )
        .route("/api/v1/automation/runs", get(list_runs))
        .route(
            "/api/v1/automation/runs/:id/retry",
            axum::routing::post(retry_run),
        )
        .with_state(state)
}

#[tokio::main]
async fn main() {
    skyview_observability::init("platform-service");
    let url = std::env::var("DATABASE_URL").expect("DATABASE_URL required");
    let pool = sqlx::postgres::PgPoolOptions::new()
        .max_connections(1)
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
