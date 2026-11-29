use axum::{
    extract::{Path, State},
    routing::{get, patch, post, put},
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
struct GridPoint {
    id: String,
    #[serde(alias = "posX")]
    pos_x: i32,
    #[serde(alias = "posY")]
    pos_y: i32,
    #[serde(default)]
    shape: Option<String>,
}

#[derive(Deserialize)]
struct LayoutUpdate {
    #[serde(alias = "floorId")]
    floor_id: String,
    positions: Vec<GridPoint>,
}

#[derive(Deserialize)]
struct MergeTables {
    #[serde(alias = "tableIds")]
    table_ids: Vec<String>,
    #[serde(alias = "primaryTableId")]
    primary_table_id: String,
}

#[derive(Deserialize)]
struct UnmergeTables {
    #[serde(alias = "groupId")]
    group_id: String,
}

#[derive(Deserialize)]
struct MoveFloor {
    #[serde(alias = "floorId")]
    floor_id: String,
}

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/", get(list).post(create))
        .route("/merge-groups", get(merge_groups))
        .route("/tables/layout", put(update_layout))
        .route("/tables/merge", post(merge_tables))
        .route("/tables/unmerge", post(unmerge_tables))
        .route("/tables/:id/position", patch(update_position))
        .route("/tables/:id/floor", patch(move_to_floor))
        .route("/:id", axum::routing::put(update).delete(remove))
        .fallback(crate::modules::generic::handle)
}

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<Value>>> {
    let rows = sqlx::query(
        r#"SELECT json_build_object(
                'id', f.id, 'branchId', f."branchId", 'name', f.name, 'sortOrder', f."sortOrder",
                'tables', (SELECT COALESCE(json_agg(row_to_json(dt)), '[]'::json)
                    FROM "DiningTable" dt WHERE dt."floorId" = f.id)
            ) AS value
            FROM "Floor" f ORDER BY f."sortOrder", f.name"#,
    )
    .fetch_all(&state.pool)
    .await
    .map_err(AppError::Db)?;
    Ok(Json(rows.into_iter().map(|row| row.get("value")).collect()))
}

async fn merge_groups(State(state): State<Arc<AppState>>) -> Result<Json<Vec<Value>>> {
    let rows =
        sqlx::query(r#"SELECT row_to_json(t) AS value FROM (SELECT * FROM "TableMergeGroup") t"#)
            .fetch_all(&state.pool)
            .await
            .map_err(AppError::Db)?;
    Ok(Json(rows.into_iter().map(|row| row.get("value")).collect()))
}

fn field(body: &Value, key: &str) -> Option<String> {
    body.get(key).and_then(Value::as_str).map(str::to_string)
}

async fn create(
    State(state): State<Arc<AppState>>,
    Json(body): Json<Value>,
) -> Result<Json<Value>> {
    let id = Uuid::new_v4().to_string();
    let name = field(&body, "name").unwrap_or_default();
    sqlx::query(
        r#"INSERT INTO "Floor" (id, "branchId", name, "createdAt", "updatedAt")
           VALUES ($1, $2, $3, NOW(), NOW())"#,
    )
    .bind(&id)
    .bind(field(&body, "branchId"))
    .bind(&name)
    .execute(&state.pool)
    .await
    .map_err(AppError::Db)?;
    Ok(Json(json!({ "id": id, "name": name })))
}

async fn update(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Result<Json<Value>> {
    sqlx::query(
        r#"UPDATE "Floor" SET name = COALESCE($1, name), "updatedAt" = NOW() WHERE id = $2"#,
    )
    .bind(field(&body, "name"))
    .bind(&id)
    .execute(&state.pool)
    .await
    .map_err(AppError::Db)?;
    Ok(Json(json!({ "id": id })))
}

async fn remove(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<axum::http::StatusCode> {
    sqlx::query(r#"DELETE FROM "Floor" WHERE id = $1"#)
        .bind(id)
        .execute(&state.pool)
        .await
        .map_err(AppError::Db)?;
    Ok(axum::http::StatusCode::NO_CONTENT)
}

async fn table_json(pool: &sqlx::PgPool, id: &str) -> Result<Value> {
    sqlx::query_scalar(r#"SELECT row_to_json(dt) FROM "DiningTable" dt WHERE id = $1"#)
        .bind(id)
        .fetch_optional(pool)
        .await
        .map_err(AppError::Db)?
        .ok_or(AppError::NotFound)
}

async fn update_position(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(point): Json<GridPoint>,
) -> Result<Json<Value>> {
    sqlx::query(r#"UPDATE "DiningTable" SET "posX" = $1, "posY" = $2 WHERE id = $3"#)
        .bind(point.pos_x)
        .bind(point.pos_y)
        .bind(&id)
        .execute(&state.pool)
        .await
        .map_err(AppError::Db)?;
    Ok(Json(table_json(&state.pool, &id).await?))
}

async fn update_layout(
    State(state): State<Arc<AppState>>,
    Json(req): Json<LayoutUpdate>,
) -> Result<Json<Value>> {
    let mut tx = state.pool.begin().await.map_err(AppError::Db)?;
    for point in &req.positions {
        let mut statement = sqlx::query(
            r#"UPDATE "DiningTable" SET "posX" = $1, "posY" = $2 WHERE id = $3 AND "floorId" = $4"#,
        );
        statement = statement
            .bind(point.pos_x)
            .bind(point.pos_y)
            .bind(&point.id)
            .bind(&req.floor_id);
        statement.execute(&mut *tx).await.map_err(AppError::Db)?;
    }
    tx.commit().await.map_err(AppError::Db)?;
    Ok(Json(
        json!({ "floorId": req.floor_id, "updated": req.positions.len() }),
    ))
}

async fn move_to_floor(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(req): Json<MoveFloor>,
) -> Result<Json<Value>> {
    let exists: bool = sqlx::query_scalar(r#"SELECT EXISTS(SELECT 1 FROM "Floor" WHERE id = $1)"#)
        .bind(&req.floor_id)
        .fetch_one(&state.pool)
        .await
        .map_err(AppError::Db)?;
    if !exists {
        return Err(AppError::BadRequest("Unknown floor.".to_string()));
    }
    sqlx::query(r#"UPDATE "DiningTable" SET "floorId" = $1 WHERE id = $2"#)
        .bind(&req.floor_id)
        .bind(&id)
        .execute(&state.pool)
        .await
        .map_err(AppError::Db)?;
    Ok(Json(table_json(&state.pool, &id).await?))
}

async fn merge_tables(
    State(state): State<Arc<AppState>>,
    Json(req): Json<MergeTables>,
) -> Result<Json<Value>> {
    if req.table_ids.len() < 2 || !req.table_ids.contains(&req.primary_table_id) {
        return Err(AppError::BadRequest(
            "A merge needs two tables and a primary table.".to_string(),
        ));
    }
    let location: Option<(String, String)> = sqlx::query_as(
        r#"SELECT "floorId", (SELECT "branchId" FROM "Floor" f WHERE f.id = dt."floorId") FROM "DiningTable" dt WHERE id = $1"#,
    )
    .bind(&req.primary_table_id)
    .fetch_optional(&state.pool)
    .await
    .map_err(AppError::Db)?;
    let (floor_id, branch_id) = location.ok_or(AppError::NotFound)?;

    let mut tx = state.pool.begin().await.map_err(AppError::Db)?;
    let id = Uuid::new_v4().to_string();
    sqlx::query(
        r#"INSERT INTO "TableMergeGroup" (id, "branchId", "floorId", "tableIds", "primaryTableId", "createdAt")
           VALUES ($1,$2,$3,$4,$5,NOW())"#,
    )
    .bind(&id)
    .bind(&branch_id)
    .bind(&floor_id)
    .bind(json!(req.table_ids))
    .bind(&req.primary_table_id)
    .execute(&mut *tx)
    .await
    .map_err(AppError::Db)?;
    for table_id in &req.table_ids {
        sqlx::query(r#"UPDATE "DiningTable" SET status = 'MERGED' WHERE id = $1"#)
            .bind(table_id)
            .execute(&mut *tx)
            .await
            .map_err(AppError::Db)?;
    }
    tx.commit().await.map_err(AppError::Db)?;
    let group: Value =
        sqlx::query_scalar(r#"SELECT row_to_json(t) FROM "TableMergeGroup" t WHERE id = $1"#)
            .bind(&id)
            .fetch_one(&state.pool)
            .await
            .map_err(AppError::Db)?;
    let mut tables = Vec::new();
    for table_id in &req.table_ids {
        tables.push(table_json(&state.pool, table_id).await?);
    }
    Ok(Json(json!({ "group": group, "tables": tables })))
}

async fn unmerge_tables(
    State(state): State<Arc<AppState>>,
    Json(req): Json<UnmergeTables>,
) -> Result<Json<Value>> {
    let ids: Option<Value> =
        sqlx::query_scalar(r#"SELECT "tableIds" FROM "TableMergeGroup" WHERE id = $1"#)
            .bind(&req.group_id)
            .fetch_optional(&state.pool)
            .await
            .map_err(AppError::Db)?;
    let ids = ids.ok_or(AppError::NotFound)?;
    let mut tx = state.pool.begin().await.map_err(AppError::Db)?;
    if let Some(list) = ids.as_array() {
        for id in list.iter().filter_map(Value::as_str) {
            sqlx::query(r#"UPDATE "DiningTable" SET status = 'AVAILABLE' WHERE id = $1"#)
                .bind(id)
                .execute(&mut *tx)
                .await
                .map_err(AppError::Db)?;
        }
    }
    sqlx::query(r#"DELETE FROM "TableMergeGroup" WHERE id = $1"#)
        .bind(&req.group_id)
        .execute(&mut *tx)
        .await
        .map_err(AppError::Db)?;
    tx.commit().await.map_err(AppError::Db)?;
    Ok(Json(json!({ "id": req.group_id, "removed": true })))
}
