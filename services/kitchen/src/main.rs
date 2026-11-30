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
use std::{net::SocketAddr, sync::Arc, time::Duration};
use uuid::Uuid;

#[derive(Clone)]
struct AppState {
    pool: PgPool,
}

#[derive(Deserialize)]
struct TicketFilter {
    #[serde(default, alias = "branchId")]
    branch_id: String,
}

#[derive(Deserialize)]
struct UpdateTicket {
    status: String,
}

#[derive(Deserialize)]
struct CreateKot {
    #[serde(alias = "order_id", alias = "orderId")]
    order_id: String,
    #[serde(default)]
    station: Option<String>,
}

#[derive(Deserialize)]
struct CreateStation {
    name: String,
    code: String,
    #[serde(default, alias = "sortOrder", alias = "sort_order")]
    sort_order: i32,
    #[serde(default = "default_station_active")]
    active: bool,
}

fn default_station_active() -> bool {
    true
}

const TICKET_JSON: &str = r#"json_build_object(
    'id', kt.id, 'orderId', kt."orderId", 'station', kt.station, 'status', kt.status,
    'priority', kt.priority, 'createdAt', kt."createdAt", 'startedAt', kt."startedAt", 'readyAt', kt."readyAt",
    'order', CASE WHEN o.id IS NULL THEN NULL ELSE json_build_object(
        'orderNumber', o."orderNumber", 'status', o.status,
        'table', (SELECT json_build_object('number', dt.number) FROM "DiningTable" dt WHERE dt.id = o."tableId"),
        'items', (SELECT COALESCE(json_agg(json_build_object(
            'id', oi.id, 'quantity', oi.quantity, 'status', oi.status,
            'menuItem', json_build_object('name', mi.name)
        )), '[]'::json) FROM "OrderItem" oi LEFT JOIN "MenuItem" mi ON mi.id = oi."menuItemId"
          WHERE oi."orderId" = o.id)
    ) END
)"#;

async fn caller_branch(pool: &PgPool, headers: &HeaderMap) -> Result<Option<String>, ApiError> {
    let id = headers
        .get("x-user-id")
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    if let Some(id) = id {
        sqlx::query_scalar(r#"SELECT "branchId" FROM "User" WHERE id = $1"#)
            .bind(id)
            .fetch_optional(pool)
            .await
            .map_err(|_| ApiError::Internal)
    } else {
        Ok(None)
    }
}

async fn list_tickets(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Query(filter): Query<TicketFilter>,
) -> Result<Json<Vec<Value>>, ApiError> {
    let branch = if filter.branch_id.is_empty() {
        caller_branch(&state.pool, &headers)
            .await?
            .unwrap_or_default()
    } else {
        filter.branch_id
    };
    let rows = sqlx::query(&format!(
        r#"SELECT {TICKET_JSON} AS value FROM "KitchenTicket" kt
           LEFT JOIN "Order" o ON o.id = kt."orderId"
           WHERE ($1 = '' OR o."branchId" = $1)
           ORDER BY kt."createdAt" DESC LIMIT 200"#
    ))
    .bind(&branch)
    .fetch_all(&state.pool)
    .await
    .map_err(|error| {
        tracing::error!(error = %error, "ticket list failed");
        ApiError::Internal
    })?;
    Ok(Json(rows.into_iter().map(|row| row.get("value")).collect()))
}

async fn update_ticket(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(req): Json<UpdateTicket>,
) -> Result<Json<Value>, ApiError> {
    let status = req.status.to_ascii_uppercase();
    let started = matches!(status.as_str(), "PREPARING" | "COMPLETED");
    let ready = status == "READY" || status == "COMPLETED";
    let result = if started && ready {
        sqlx::query(r#"UPDATE "KitchenTicket" SET status = $1, "startedAt" = COALESCE("startedAt", NOW()), "readyAt" = COALESCE("readyAt", NOW()) WHERE id = $2"#)
            .bind(&status).bind(&id).execute(&state.pool).await
    } else if started {
        sqlx::query(r#"UPDATE "KitchenTicket" SET status = $1, "startedAt" = COALESCE("startedAt", NOW()) WHERE id = $2"#)
            .bind(&status).bind(&id).execute(&state.pool).await
    } else {
        sqlx::query(r#"UPDATE "KitchenTicket" SET status = $1 WHERE id = $2"#)
            .bind(&status).bind(&id).execute(&state.pool).await
    }
    .map_err(|error| {
        tracing::error!(error = %error, "ticket update failed");
        ApiError::Internal
    })?;
    if result.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    Ok(Json(json!({ "id": id, "status": status })))
}

async fn list_stations(State(state): State<Arc<AppState>>) -> Result<Json<Vec<Value>>, ApiError> {
    let rows = sqlx::query(
        r#"SELECT json_build_object('id', id, 'name', name, 'code', code, 'active', active, 'sortOrder', "sortOrder") AS value
           FROM "KitchenStation" ORDER BY "sortOrder", name"#,
    )
    .fetch_all(&state.pool)
    .await
    .map_err(|_| ApiError::Internal)?;
    Ok(Json(rows.into_iter().map(|row| row.get("value")).collect()))
}

async fn create_station(
    State(state): State<Arc<AppState>>,
    Json(req): Json<CreateStation>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    if req.name.trim().is_empty() || req.code.trim().is_empty() {
        return Err(ApiError::BadRequest("Name and code required".to_string()));
    }
    let duplicate: bool =
        sqlx::query_scalar(r#"SELECT EXISTS(SELECT 1 FROM "KitchenStation" WHERE code = $1)"#)
            .bind(req.code.trim())
            .fetch_one(&state.pool)
            .await
            .map_err(|_| ApiError::Internal)?;
    if duplicate {
        return Err(ApiError::Conflict(
            "Station code already exists".to_string(),
        ));
    }
    let id = Uuid::new_v4().to_string();
    sqlx::query(
        r#"INSERT INTO "KitchenStation" (id, name, code, active, "sortOrder", "createdAt", "updatedAt")
           VALUES ($1,$2,$3,$4,$5,NOW(),NOW())"#,
    )
    .bind(&id)
    .bind(req.name.trim())
    .bind(req.code.trim())
    .bind(req.active)
    .bind(req.sort_order)
    .execute(&state.pool)
    .await
    .map_err(|_| ApiError::Internal)?;
    Ok((
        StatusCode::CREATED,
        Json(json!({ "id": id, "name": req.name, "code": req.code })),
    ))
}

async fn update_station(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(req): Json<CreateStation>,
) -> Result<Json<Value>, ApiError> {
    let result = sqlx::query(
        r#"UPDATE "KitchenStation" SET name = $1, code = $2, "sortOrder" = $3, active = $4, "updatedAt" = NOW() WHERE id = $5"#,
    )
    .bind(req.name.trim())
    .bind(req.code.trim())
    .bind(req.sort_order)
    .bind(req.active)
    .bind(&id)
    .execute(&state.pool)
    .await
    .map_err(|_| ApiError::Internal)?;
    if result.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    Ok(Json(
        json!({ "id": id, "name": req.name, "code": req.code }),
    ))
}

async fn delete_station(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    let result = sqlx::query(r#"DELETE FROM "KitchenStation" WHERE id = $1"#)
        .bind(&id)
        .execute(&state.pool)
        .await
        .map_err(|_| ApiError::Internal)?;
    if result.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn create_kot(
    State(state): State<Arc<AppState>>,
    Json(req): Json<CreateKot>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    let exists: bool = sqlx::query_scalar(
        r#"SELECT EXISTS(SELECT 1 FROM "Order" WHERE id = $1 AND "deletedAt" IS NULL)"#,
    )
    .bind(&req.order_id)
    .fetch_one(&state.pool)
    .await
    .map_err(|_| ApiError::Internal)?;
    if !exists {
        return Err(ApiError::NotFound);
    }
    let existing: Option<String> = sqlx::query_scalar(
        r#"SELECT id FROM "KitchenTicket" WHERE "orderId" = $1 ORDER BY "createdAt" DESC LIMIT 1"#,
    )
    .bind(&req.order_id)
    .fetch_optional(&state.pool)
    .await
    .map_err(|_| ApiError::Internal)?;
    if let Some(id) = existing {
        let row = sqlx::query(
            r#"SELECT json_build_object('id', id, 'orderId', "orderId", 'station', station, 'status', status) AS value
               FROM "KitchenTicket" WHERE id = $1"#,
        )
        .bind(&id)
        .fetch_one(&state.pool)
        .await
        .map_err(|_| ApiError::Internal)?;
        return Ok((StatusCode::OK, Json(row.get("value"))));
    }
    let id = Uuid::new_v4().to_string();
    let station = req.station.unwrap_or_else(|| "MAIN".to_string());
    sqlx::query(
        r#"INSERT INTO "KitchenTicket" (id, "orderId", station, status, priority, "createdAt")
           VALUES ($1,$2,$3,'PENDING',1,NOW())"#,
    )
    .bind(&id)
    .bind(&req.order_id)
    .bind(&station)
    .execute(&state.pool)
    .await
    .map_err(|error| {
        tracing::error!(error = %error, "KOT create failed");
        ApiError::Internal
    })?;
    Ok((
        StatusCode::CREATED,
        Json(json!({ "id": id, "orderId": req.order_id, "station": station, "status": "PENDING" })),
    ))
}

fn app(state: Arc<AppState>) -> Router {
    Router::new()
        .route(
            "/health",
            get(|| async { Json(json!({"status":"ok","service":"kitchen"})) }),
        )
        .route("/ready", get(|| async { Json(json!({"ready":true})) }))
        .route("/api/v1/kitchen/tickets", get(list_tickets))
        .route(
            "/api/v1/kitchen/tickets/:id",
            axum::routing::patch(update_ticket),
        )
        .route(
            "/api/v1/kitchen/stations",
            get(list_stations).post(create_station),
        )
        .route(
            "/api/v1/kitchen/stations/:id",
            axum::routing::put(update_station).delete(delete_station),
        )
        .route("/api/v1/kot", get(list_tickets).post(create_kot))
        .route("/api/v1/kot/:id", axum::routing::patch(update_ticket))
        .with_state(state)
}

#[tokio::main]
async fn main() {
    skyview_observability::init("kitchen-service");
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
        .unwrap_or(8004);
    let listener = tokio::net::TcpListener::bind(SocketAddr::from(([0, 0, 0, 0], port)))
        .await
        .expect("failed to bind kitchen service");
    tracing::info!(port, "kitchen service listening");
    axum::serve(listener, app(state))
        .with_graceful_shutdown(shutdown())
        .await
        .expect("kitchen service failed");
}

async fn shutdown() {
    let _ = tokio::signal::ctrl_c().await;
}
