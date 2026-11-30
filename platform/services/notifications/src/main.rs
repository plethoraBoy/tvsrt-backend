use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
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
struct NotificationInput {
    #[serde(alias = "userId", alias = "user_id")]
    user_id: Option<String>,
    #[serde(alias = "branchId", alias = "branch_id")]
    branch_id: Option<String>,
    #[serde(default)]
    kind: Option<String>,
    title: String,
    #[serde(default)]
    body: Option<String>,
    #[serde(default)]
    channel: Option<String>,
}

async fn caller_branch(pool: &PgPool, headers: &HeaderMap) -> Result<Option<String>, ApiError> {
    let id = headers
        .get("x-user-id")
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    if let Some(id) = id {
        sqlx::query_scalar(r#"SELECT "branchId" FROM "User" WHERE id=$1"#)
            .bind(id)
            .fetch_optional(pool)
            .await
            .map_err(|_| ApiError::Internal)
    } else {
        Ok(None)
    }
}

async fn list_notifications(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Query(query): Query<HashMap<String, String>>,
) -> Result<Json<Vec<Value>>, ApiError> {
    let branch = query
        .get("branchId")
        .cloned()
        .or(caller_branch(&state.pool, &headers).await?)
        .unwrap_or_default();
    let rows = sqlx::query(
        r#"SELECT json_build_object('id',id,'userId',"userId",'branchId',"branchId",'type',type,
               'title',title,'body',body,'channel',channel,'status',status,'readAt',"readAt",'createdAt',"createdAt") AS value
           FROM "Notification" WHERE ($1='' OR "branchId"=$1) ORDER BY "createdAt" DESC LIMIT 200"#,
    )
    .bind(&branch)
    .fetch_all(&state.pool).await.map_err(|error| {
        tracing::error!(error=%error,"notification list failed");
        ApiError::Internal
    })?;
    Ok(Json(rows.into_iter().map(|r| r.get("value")).collect()))
}

async fn create_notification(
    State(state): State<Arc<AppState>>,
    Json(req): Json<NotificationInput>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    if req.title.trim().is_empty() {
        return Err(ApiError::BadRequest("Title required".to_string()));
    }
    let id = Uuid::new_v4().to_string();
    sqlx::query(
        r#"INSERT INTO "Notification" (id,"userId","branchId",type,title,body,channel,status,"createdAt","updatedAt")
           VALUES ($1,$2,$3,$4,$5,$6,$7,'PENDING',NOW(),NOW())"#,
    )
    .bind(&id).bind(req.user_id).bind(req.branch_id)
    .bind(req.kind.unwrap_or_else(|| "INFO".to_string())).bind(req.title.trim()).bind(req.body)
    .bind(req.channel.unwrap_or_else(|| "IN_APP".to_string()))
    .execute(&state.pool).await.map_err(|_| ApiError::Internal)?;
    Ok((StatusCode::CREATED, Json(json!({ "id": id }))))
}

async fn mark_read(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    sqlx::query(
        r#"UPDATE "Notification" SET status='READ', "readAt"=NOW(), "updatedAt"=NOW() WHERE id=$1"#,
    )
    .bind(&id)
    .execute(&state.pool)
    .await
    .map_err(|_| ApiError::Internal)?;
    Ok(Json(json!({ "id": id, "status": "READ" })))
}

async fn integration_status(
    State(state): State<Arc<AppState>>,
) -> Result<Json<Vec<Value>>, ApiError> {
    let rows = sqlx::query(
        r#"SELECT json_build_object('id',id,'provider',provider,'displayName',"displayName",'enabled',enabled,'status',status) AS value FROM "IntegrationConnection" ORDER BY provider"#,
    )
    .fetch_all(&state.pool).await.map_err(|_| ApiError::Internal)?;
    Ok(Json(rows.into_iter().map(|r| r.get("value")).collect()))
}

async fn integration_logs(
    State(state): State<Arc<AppState>>,
) -> Result<Json<Vec<Value>>, ApiError> {
    let rows = sqlx::query(
        r#"SELECT json_build_object('id',id,'provider',provider,'event',event,'status',status,'message',message,'createdAt',"createdAt") AS value FROM "IntegrationLog" ORDER BY "createdAt" DESC LIMIT 100"#,
    )
    .fetch_all(&state.pool).await.map_err(|_| ApiError::Internal)?;
    Ok(Json(rows.into_iter().map(|r| r.get("value")).collect()))
}

fn app(state: Arc<AppState>) -> Router {
    Router::new()
        .route(
            "/health",
            get(|| async { Json(json!({"status":"ok","service":"notifications"})) }),
        )
        .route("/ready", get(|| async { Json(json!({"ready":true})) }))
        .route(
            "/api/v1/notifications",
            get(list_notifications).post(create_notification),
        )
        .route(
            "/api/v1/notifications/:id/read",
            axum::routing::patch(mark_read),
        )
        .route("/api/v1/integrations/status", get(integration_status))
        .route("/api/v1/integrations/logs", get(integration_logs))
        .with_state(state)
}

#[tokio::main]
async fn main() {
    skyview_observability::init("notifications-service");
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
        .unwrap_or(8011);
    let listener = tokio::net::TcpListener::bind(SocketAddr::from(([0, 0, 0, 0], port)))
        .await
        .expect("failed to bind");
    tracing::info!(port, "notifications service listening");
    axum::serve(listener, app(state))
        .with_graceful_shutdown(shutdown())
        .await
        .expect("notifications service failed");
}

async fn shutdown() {
    let _ = tokio::signal::ctrl_c().await;
}
