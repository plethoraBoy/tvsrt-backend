use axum::{
    extract::{Path, State},
    routing::{get, patch},
    Json, Router,
};
use serde::Deserialize;
use serde_json::json;
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::{audit, AppState, CurrentUser};
use crate::errors::{AppError, Result};

#[derive(Deserialize)]
struct CreateKot {
    #[serde(alias = "order_id")]
    order_id: String,
    #[serde(default)]
    station: Option<String>,
}

#[derive(Deserialize)]
struct UpdateKot {
    status: String,
}

#[derive(serde::Serialize)]
struct KotDto {
    id: String,
    order_id: String,
    station: String,
    status: String,
}

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/", get(list).post(create))
        .route("/:id", patch(update))
}

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<KotDto>>> {
    let rows = sqlx::query(
        r#"SELECT id, "orderId", station, status FROM "KitchenTicket" ORDER BY "createdAt" DESC LIMIT 100"#,
    )
    .fetch_all(&state.pool)
    .await
    .map_err(AppError::Db)?;
    let items = rows
        .into_iter()
        .map(|r| KotDto {
            id: r.get("id"),
            order_id: r.get("orderId"),
            station: r.get("station"),
            status: r.get("status"),
        })
        .collect();
    Ok(Json(items))
}

async fn create(
    State(state): State<Arc<AppState>>,
    axum::extract::Extension(actor): axum::extract::Extension<CurrentUser>,
    Json(req): Json<CreateKot>,
) -> Result<(axum::http::StatusCode, Json<KotDto>)> {
    let order_exists: bool = sqlx::query_scalar(
        r#"SELECT EXISTS(SELECT 1 FROM "Order" WHERE id = $1 AND "deletedAt" IS NULL)"#,
    )
    .bind(&req.order_id)
    .fetch_one(&state.pool)
    .await
    .map_err(AppError::Db)?;
    if !order_exists {
        return Err(AppError::NotFound);
    }
    let existing: Option<String> = sqlx::query_scalar(
        r#"SELECT id FROM "KitchenTicket" WHERE "orderId" = $1 ORDER BY "createdAt" DESC LIMIT 1"#,
    )
    .bind(&req.order_id)
    .fetch_optional(&state.pool)
    .await
    .map_err(AppError::Db)?;
    if let Some(id) = existing {
        return fetch_dto(&state, &id)
            .await
            .map(|dto| (axum::http::StatusCode::OK, Json(dto)));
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
    .map_err(AppError::Db)?;
    audit::record(
        &state.pool,
        Some(&actor.0),
        "CREATE",
        "KitchenTicket",
        Some(&id),
        None,
    )
    .await
    .map_err(AppError::Db)?;
    Ok((
        axum::http::StatusCode::CREATED,
        Json(fetch_dto(&state, &id).await?),
    ))
}

async fn update(
    State(state): State<Arc<AppState>>,
    axum::extract::Extension(actor): axum::extract::Extension<CurrentUser>,
    Path(id): Path<String>,
    Json(req): Json<UpdateKot>,
) -> Result<Json<KotDto>> {
    sqlx::query(r#"UPDATE "KitchenTicket" SET status = $1 WHERE id = $2"#)
        .bind(&req.status)
        .bind(&id)
        .execute(&state.pool)
        .await
        .map_err(AppError::Db)?;
    audit::record(
        &state.pool,
        Some(&actor.0),
        "UPDATE",
        "KitchenTicket",
        Some(&id),
        Some(json!({"status": req.status})),
    )
    .await
    .map_err(AppError::Db)?;
    Ok(Json(fetch_dto(&state, &id).await?))
}

async fn fetch_dto(state: &Arc<AppState>, id: &str) -> Result<KotDto> {
    let row =
        sqlx::query(r#"SELECT id, "orderId", station, status FROM "KitchenTicket" WHERE id = $1"#)
            .bind(id)
            .fetch_optional(&state.pool)
            .await
            .map_err(AppError::Db)?
            .ok_or(AppError::NotFound)?;
    Ok(KotDto {
        id: row.get("id"),
        order_id: row.get("orderId"),
        station: row.get("station"),
        status: row.get("status"),
    })
}
