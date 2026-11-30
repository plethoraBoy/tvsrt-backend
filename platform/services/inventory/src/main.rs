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
struct StockInput {
    #[serde(alias = "ingredientId", alias = "ingredient_id")]
    ingredient_id: String,
    #[serde(alias = "branchId", alias = "branch_id")]
    branch_id: String,
    quantity: f64,
}

#[derive(Deserialize)]
struct SupplierInput {
    name: String,
    #[serde(default)]
    contact: Option<String>,
    #[serde(default)]
    phone: Option<String>,
}

#[derive(Deserialize)]
struct PurchaseInput {
    #[serde(alias = "supplierId", alias = "supplier_id")]
    supplier_id: String,
    #[serde(alias = "branchId", alias = "branch_id")]
    branch_id: String,
    #[serde(default)]
    total: f64,
}

#[derive(Deserialize)]
struct WasteInput {
    #[serde(alias = "branchId", alias = "branch_id")]
    branch_id: String,
    #[serde(alias = "ingredientId", alias = "ingredient_id")]
    ingredient_id: String,
    quantity: f64,
    #[serde(default)]
    reason: Option<String>,
}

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

async fn list_inventory(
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
        r#"SELECT json_build_object('id', id, 'branchId', "branchId", 'ingredientId', "ingredientId",
               'quantity', quantity::float8, 'updatedAt', "updatedAt") AS value
           FROM "Inventory" WHERE ($1 = '' OR "branchId" = $1) ORDER BY "ingredientId" LIMIT 200"#,
    )
    .bind(&branch)
    .fetch_all(&state.pool)
    .await
    .map_err(|_| ApiError::Internal)?;
    Ok(Json(rows.into_iter().map(|row| row.get("value")).collect()))
}

async fn list_ingredients(
    State(state): State<Arc<AppState>>,
) -> Result<Json<Vec<Value>>, ApiError> {
    let rows = sqlx::query(
        r#"SELECT json_build_object('id', id, 'name', name, 'unit', unit, 'minStock', "minStock"::float8,
               'costPerUnit', "costPerUnit"::float8) AS value FROM "Ingredient"
           ORDER BY name LIMIT 200"#,
    )
    .fetch_all(&state.pool)
    .await
    .map_err(|error| {
        tracing::error!(error = %error, "ingredient list failed");
        ApiError::Internal
    })?;
    Ok(Json(rows.into_iter().map(|row| row.get("value")).collect()))
}

async fn reorder_alerts(State(state): State<Arc<AppState>>) -> Result<Json<Vec<Value>>, ApiError> {
    let rows = sqlx::query(
        r#"SELECT json_build_object('ingredientId', inv."ingredientId", 'ingredient',
               json_build_object('id', i.id, 'name', i.name, 'unit', i.unit, 'minStock', i."minStock"),
               'quantity', inv.quantity::float8, 'minStock', i."minStock"::float8,
               'suggestedQty', GREATEST(i."minStock" - inv.quantity, 0)::float8) AS value
           FROM "Inventory" inv JOIN "Ingredient" i ON i.id = inv."ingredientId"
           WHERE inv.quantity < i."minStock" ORDER BY i.name"#,
    )
    .fetch_all(&state.pool)
    .await
    .map_err(|_| ApiError::Internal)?;
    Ok(Json(rows.into_iter().map(|row| row.get("value")).collect()))
}

async fn write_stock(state: &AppState, req: &StockInput, mode: &str) -> Result<Value, ApiError> {
    if !req.quantity.is_finite() || (mode == "SET" && req.quantity < 0.0) {
        return Err(ApiError::BadRequest("Invalid quantity".to_string()));
    }
    let mut tx = state.pool.begin().await.map_err(|_| ApiError::Internal)?;
    sqlx::query(
        r#"INSERT INTO "StockAdjustment" (id,"branchId","ingredientId",type,quantity,"createdAt")
           VALUES ($1,$2,$3,$4,$5,NOW())"#,
    )
    .bind(Uuid::new_v4().to_string())
    .bind(&req.branch_id)
    .bind(&req.ingredient_id)
    .bind(mode)
    .bind(req.quantity)
    .execute(&mut *tx)
    .await
    .map_err(|_| ApiError::Internal)?;
    if mode == "SET" {
        sqlx::query(r#"UPDATE "Inventory" SET quantity = $1, "updatedAt" = NOW() WHERE "branchId" = $2 AND "ingredientId" = $3"#)
            .bind(req.quantity).bind(&req.branch_id).bind(&req.ingredient_id).execute(&mut *tx).await
    } else {
        sqlx::query(r#"UPDATE "Inventory" SET quantity = quantity + $1, "updatedAt" = NOW() WHERE "branchId" = $2 AND "ingredientId" = $3"#)
            .bind(req.quantity).bind(&req.branch_id).bind(&req.ingredient_id).execute(&mut *tx).await
    }
    .map_err(|error| {
        tracing::error!(error = %error, "stock update failed");
        ApiError::Internal
    })?;
    tx.commit().await.map_err(|_| ApiError::Internal)?;
    let quantity: f64 = sqlx::query_scalar(
        r#"SELECT quantity::float8 FROM "Inventory" WHERE "branchId" = $1 AND "ingredientId" = $2"#,
    )
    .bind(&req.branch_id)
    .bind(&req.ingredient_id)
    .fetch_one(&state.pool)
    .await
    .map_err(|_| ApiError::Internal)?;
    Ok(
        json!({ "ingredientId": req.ingredient_id, "branchId": req.branch_id, "quantity": quantity }),
    )
}

async fn adjust(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(req): Json<StockInput>,
) -> Result<Json<Value>, ApiError> {
    if let Some(owned) = caller_branch(&state.pool, &headers).await? {
        if owned != req.branch_id {
            return Err(ApiError::Forbidden);
        }
    }
    Ok(Json(write_stock(&state, &req, "ADJUSTMENT").await?))
}

async fn set_stock(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(req): Json<StockInput>,
) -> Result<Json<Value>, ApiError> {
    if let Some(owned) = caller_branch(&state.pool, &headers).await? {
        if owned != req.branch_id {
            return Err(ApiError::Forbidden);
        }
    }
    Ok(Json(write_stock(&state, &req, "SET").await?))
}

async fn list_suppliers(State(state): State<Arc<AppState>>) -> Result<Json<Vec<Value>>, ApiError> {
    let rows = sqlx::query(
        r#"SELECT json_build_object('id',id,'name',name,'contact',contact,'phone',phone) AS value FROM "Supplier" ORDER BY name"#,
    )
    .fetch_all(&state.pool)
    .await
    .map_err(|_| ApiError::Internal)?;
    Ok(Json(rows.into_iter().map(|row| row.get("value")).collect()))
}

async fn create_supplier(
    State(state): State<Arc<AppState>>,
    Json(req): Json<SupplierInput>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    if req.name.trim().is_empty() {
        return Err(ApiError::BadRequest("Supplier name required".to_string()));
    }
    let id = Uuid::new_v4().to_string();
    sqlx::query(
        r#"INSERT INTO "Supplier" (id,name,contact,phone,"updatedAt") VALUES ($1,$2,$3,$4,NOW())"#,
    )
    .bind(&id)
    .bind(req.name.trim())
    .bind(req.contact)
    .bind(req.phone)
    .execute(&state.pool)
    .await
    .map_err(|_| ApiError::Internal)?;
    Ok((
        StatusCode::CREATED,
        Json(json!({ "id": id, "name": req.name })),
    ))
}

async fn delete_supplier(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    let result = sqlx::query(r#"DELETE FROM "Supplier" WHERE id = $1"#)
        .bind(&id)
        .execute(&state.pool)
        .await
        .map_err(|_| ApiError::Internal)?;
    if result.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn list_purchase_orders(
    State(state): State<Arc<AppState>>,
) -> Result<Json<Vec<Value>>, ApiError> {
    let rows = sqlx::query(
        r#"SELECT json_build_object('id',id,'supplierId',"supplierId",'branchId',"branchId",'status',status,'total',total::float8) AS value FROM "PurchaseOrder" ORDER BY "updatedAt" DESC LIMIT 100"#,
    )
    .fetch_all(&state.pool).await.map_err(|_| ApiError::Internal)?;
    Ok(Json(rows.into_iter().map(|row| row.get("value")).collect()))
}

async fn create_purchase_order(
    State(state): State<Arc<AppState>>,
    Json(req): Json<PurchaseInput>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    let id = Uuid::new_v4().to_string();
    sqlx::query(r#"INSERT INTO "PurchaseOrder" (id,"supplierId","branchId",status,total,"updatedAt") VALUES ($1,$2,$3,'PENDING',$4,NOW())"#)
        .bind(&id).bind(&req.supplier_id).bind(&req.branch_id).bind(req.total)
        .execute(&state.pool).await.map_err(|_| ApiError::Internal)?;
    Ok((
        StatusCode::CREATED,
        Json(json!({ "id": id, "supplierId": req.supplier_id })),
    ))
}

async fn list_waste(State(state): State<Arc<AppState>>) -> Result<Json<Vec<Value>>, ApiError> {
    let rows = sqlx::query(
        r#"SELECT json_build_object('id',id,'branchId',"branchId",'ingredientId',"ingredientId",'quantity',quantity::float8,'reason',reason) AS value FROM "WasteRecord" ORDER BY "createdAt" DESC LIMIT 100"#,
    )
    .fetch_all(&state.pool).await.map_err(|_| ApiError::Internal)?;
    Ok(Json(rows.into_iter().map(|row| row.get("value")).collect()))
}

async fn create_waste(
    State(state): State<Arc<AppState>>,
    Json(req): Json<WasteInput>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    if req.quantity <= 0.0 {
        return Err(ApiError::BadRequest(
            "Waste quantity must be positive".to_string(),
        ));
    }
    let id = Uuid::new_v4().to_string();
    sqlx::query(r#"INSERT INTO "WasteRecord" (id,"branchId","ingredientId",quantity,reason,"createdAt") VALUES ($1,$2,$3,$4,$5,NOW())"#)
        .bind(&id).bind(&req.branch_id).bind(&req.ingredient_id).bind(req.quantity).bind(req.reason)
        .execute(&state.pool).await.map_err(|_| ApiError::Internal)?;
    Ok((
        StatusCode::CREATED,
        Json(json!({ "id": id, "quantity": req.quantity })),
    ))
}

fn app(state: Arc<AppState>) -> Router {
    Router::new()
        .route(
            "/health",
            get(|| async { Json(json!({"status":"ok","service":"inventory"})) }),
        )
        .route("/ready", get(|| async { Json(json!({"ready":true})) }))
        .route("/api/v1/inventory", get(list_inventory))
        .route("/api/v1/inventory/adjust", axum::routing::post(adjust))
        .route("/api/v1/inventory/set", axum::routing::put(set_stock))
        .route("/api/v1/inventory/reorder/alerts", get(reorder_alerts))
        .route("/api/v1/ingredients", get(list_ingredients))
        .route("/api/v1/ingredients/inventory", get(list_inventory))
        .route(
            "/api/v1/ingredients/inventory/adjust",
            axum::routing::post(adjust),
        )
        .route(
            "/api/v1/ingredients/inventory/set",
            axum::routing::put(set_stock),
        )
        .route("/api/v1/ingredients/reorder/alerts", get(reorder_alerts))
        .route(
            "/api/v1/suppliers",
            get(list_suppliers).post(create_supplier),
        )
        .route(
            "/api/v1/suppliers/:id",
            axum::routing::delete(delete_supplier),
        )
        .route(
            "/api/v1/purchase-orders",
            get(list_purchase_orders).post(create_purchase_order),
        )
        .route("/api/v1/waste", get(list_waste).post(create_waste))
        .with_state(state)
}

#[tokio::main]
async fn main() {
    skyview_observability::init("inventory-service");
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
        .unwrap_or(8007);
    let listener = tokio::net::TcpListener::bind(SocketAddr::from(([0, 0, 0, 0], port)))
        .await
        .expect("failed to bind inventory service");
    tracing::info!(port, "inventory service listening");
    axum::serve(listener, app(state))
        .with_graceful_shutdown(shutdown())
        .await
        .expect("inventory service failed");
}

async fn shutdown() {
    let _ = tokio::signal::ctrl_c().await;
}
