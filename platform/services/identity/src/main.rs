use axum::{
    extract::{Extension, Request, State},
    http::{header, HeaderMap},
    middleware::{self, Next},
    routing::get,
    Json, Router,
};
use jsonwebtoken::{decode, encode, DecodingKey, EncodingKey, Header as JwtHeader, Validation};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use skyview_auth::{verify_access, Claims};
use skyview_common::ApiError;
use sqlx::{PgPool, Row};
use std::{net::SocketAddr, sync::Arc, time::Duration};
use uuid::Uuid;

const ACCESS_TTL: i64 = 15 * 60;
const REFRESH_TTL: i64 = 7 * 24 * 60 * 60;

#[derive(Clone)]
struct AppState {
    pool: PgPool,
    jwt_secret: String,
    refresh_secret: String,
}

#[derive(Deserialize)]
struct LoginRequest {
    #[serde(alias = "email")]
    identifier: String,
    password: String,
}

#[derive(Deserialize)]
struct RefreshRequest {
    #[serde(rename = "refreshToken", alias = "refresh_token")]
    refresh_token: String,
}

#[derive(Serialize)]
struct TokenPair {
    #[serde(rename = "accessToken")]
    access_token: String,
    #[serde(rename = "refreshToken")]
    refresh_token: String,
}

struct UserAccount {
    id: String,
    email: String,
    name: String,
    password_hash: String,
    role_id: String,
    role: String,
}

const USER_COLUMNS: &str = r#"SELECT u.id, u.email, u.name, u."passwordHash", u."roleId",
        r.name AS role_name
    FROM "User" u JOIN "Role" r ON r.id = u."roleId""#;

async fn fetch_user(
    pool: &PgPool,
    by_id: bool,
    value: &str,
) -> Result<Option<UserAccount>, ApiError> {
    let where_clause = if by_id {
        r#" WHERE u.id = $1 AND u.active = true AND u."deletedAt" IS NULL"#
    } else {
        r#" WHERE (lower(u.email) = lower($1) OR lower(u.username) = lower($1))
            AND u.active = true AND u."deletedAt" IS NULL"#
    };
    let row = sqlx::query(&format!("{USER_COLUMNS}{where_clause}"))
        .bind(value)
        .fetch_optional(pool)
        .await
        .map_err(|error| {
            tracing::error!(error = %error, "identity user lookup failed");
            ApiError::Internal
        })?;
    Ok(row.map(|row| UserAccount {
        id: row.get("id"),
        email: row.get("email"),
        name: row.get("name"),
        password_hash: row.get("passwordHash"),
        role_id: row.get("roleId"),
        role: row.get("role_name"),
    }))
}

async fn user_payload(pool: &PgPool, user: &UserAccount) -> Result<Value, ApiError> {
    let rows = sqlx::query(
        r#"SELECT p.key FROM "Permission" p
           JOIN "RolePermission" rp ON rp."permissionId" = p.id
           WHERE rp."roleId" = $1 ORDER BY p.key"#,
    )
    .bind(&user.role_id)
    .fetch_all(pool)
    .await
    .map_err(|error| {
        tracing::error!(error = %error, "permission lookup failed");
        ApiError::Internal
    })?;
    let permissions: Vec<String> = rows.iter().map(|row| row.get("key")).collect();
    let branch: Option<(Option<String>, Option<String>)> = sqlx::query_as(
        r#"SELECT u."branchId", b.name FROM "User" u
           LEFT JOIN "Branch" b ON b.id = u."branchId" WHERE u.id = $1"#,
    )
    .bind(&user.id)
    .fetch_optional(pool)
    .await
    .map_err(|_| ApiError::Internal)?;
    Ok(json!({
        "id": user.id,
        "name": user.name,
        "email": user.email,
        "username": user.email,
        "role": user.role,
        "roleId": user.role_id,
        "branchId": branch.as_ref().map(|b| b.0.clone()),
        "branchName": branch.as_ref().map(|b| b.1.clone()),
        "permissions": permissions,
    }))
}

fn make_claims(user: &UserAccount, typ: &str, ttl: i64) -> Claims {
    Claims {
        sub: user.id.clone(),
        email: user.email.clone(),
        role_id: user.role_id.clone(),
        role: user.role.clone(),
        typ: typ.to_string(),
        jti: Uuid::new_v4().to_string(),
        exp: (chrono::Utc::now() + chrono::Duration::seconds(ttl)).timestamp() as usize,
    }
}

fn encode_token(claims: &Claims, secret: &str) -> Result<String, ApiError> {
    encode(
        &JwtHeader::default(),
        claims,
        &EncodingKey::from_secret(secret.as_bytes()),
    )
    .map_err(|_| ApiError::Internal)
}

async fn issue_tokens(
    state: &AppState,
    user: &UserAccount,
    headers: &HeaderMap,
) -> Result<TokenPair, ApiError> {
    let access = make_claims(user, "access", ACCESS_TTL);
    let refresh = make_claims(user, "refresh", REFRESH_TTL);
    let family_id = Uuid::new_v4().to_string();
    sqlx::query(
        r#"INSERT INTO "RefreshToken" (id, "userId", jti, "tokenHash", "familyId", "expiresAt", ip, "userAgent", "createdAt")
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NOW())"#,
    )
    .bind(Uuid::new_v4().to_string())
    .bind(&user.id)
    .bind(&refresh.jti)
    .bind(sha256(&refresh.jti).iter().map(|byte| format!("{byte:02x}")).collect::<String>())
    .bind(&family_id)
    .bind(chrono::Utc::now().naive_utc() + chrono::Duration::seconds(REFRESH_TTL))
    .bind(headers.get("x-forwarded-for").and_then(|v| v.to_str().ok()).map(str::to_string))
    .bind(headers.get(header::USER_AGENT).and_then(|v| v.to_str().ok()).map(str::to_string))
    .execute(&state.pool)
    .await
    .map_err(|error| {
        tracing::error!(error = %error, "refresh token insert failed");
        ApiError::Internal
    })?;
    Ok(TokenPair {
        access_token: encode_token(&access, &state.jwt_secret)?,
        refresh_token: encode_token(&refresh, &state.refresh_secret)?,
    })
}

fn sha256(value: &str) -> [u8; 32] {
    use sha2::{Digest, Sha256};
    let mut hasher = Sha256::new();
    hasher.update(value.as_bytes());
    let result = hasher.finalize();
    let mut bytes = [0u8; 32];
    bytes.copy_from_slice(&result);
    bytes
}

async fn login(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(req): Json<LoginRequest>,
) -> Result<Json<Value>, ApiError> {
    let user = fetch_user(&state.pool, false, &req.identifier)
        .await?
        .ok_or(ApiError::Unauthorized)?;
    let valid = bcrypt::verify(&req.password, &user.password_hash).unwrap_or(false);
    if !valid {
        return Err(ApiError::Unauthorized);
    }
    let tokens = issue_tokens(&state, &user, &headers).await?;
    Ok(Json(
        json!({ "user": user_payload(&state.pool, &user).await?, "accessToken": tokens.access_token, "refreshToken": tokens.refresh_token }),
    ))
}

async fn refresh(
    State(state): State<Arc<AppState>>,
    Json(req): Json<RefreshRequest>,
) -> Result<Json<Value>, ApiError> {
    let data = decode::<Claims>(
        &req.refresh_token,
        &DecodingKey::from_secret(state.refresh_secret.as_bytes()),
        &Validation::default(),
    )
    .map_err(|_| ApiError::Unauthorized)?;
    if data.claims.typ != "refresh" {
        return Err(ApiError::Unauthorized);
    }
    let row = sqlx::query(
        r#"SELECT "userId" FROM "RefreshToken" WHERE jti = $1 AND "revokedAt" IS NULL"#,
    )
    .bind(&data.claims.jti)
    .fetch_optional(&state.pool)
    .await
    .map_err(|_| ApiError::Internal)?
    .ok_or(ApiError::Unauthorized)?;
    let user_id: String = row.get("userId");
    let user = fetch_user(&state.pool, true, &user_id)
        .await?
        .ok_or(ApiError::Unauthorized)?;
    sqlx::query(r#"UPDATE "RefreshToken" SET "revokedAt" = NOW() WHERE jti = $1"#)
        .bind(&data.claims.jti)
        .execute(&state.pool)
        .await
        .map_err(|_| ApiError::Internal)?;
    let tokens = issue_tokens(&state, &user, &HeaderMap::new()).await?;
    Ok(Json(
        json!({ "accessToken": tokens.access_token, "refreshToken": tokens.refresh_token }),
    ))
}

async fn logout(
    State(state): State<Arc<AppState>>,
    Json(req): Json<RefreshRequest>,
) -> Result<Json<Value>, ApiError> {
    if let Ok(data) = decode::<Claims>(
        &req.refresh_token,
        &DecodingKey::from_secret(state.refresh_secret.as_bytes()),
        &Validation::default(),
    ) {
        sqlx::query(r#"UPDATE "RefreshToken" SET "revokedAt" = NOW() WHERE jti = $1"#)
            .bind(&data.claims.jti)
            .execute(&state.pool)
            .await
            .map_err(|_| ApiError::Internal)?;
    }
    Ok(Json(json!({ "success": true })))
}

async fn me(
    State(state): State<Arc<AppState>>,
    Extension(claims): Extension<Claims>,
) -> Result<Json<Value>, ApiError> {
    let user = fetch_user(&state.pool, true, &claims.sub)
        .await?
        .ok_or(ApiError::Unauthorized)?;
    Ok(Json(
        json!({ "user": user_payload(&state.pool, &user).await? }),
    ))
}

async fn list_users(State(state): State<Arc<AppState>>) -> Result<Json<Vec<Value>>, ApiError> {
    let rows = sqlx::query(
        r#"SELECT json_build_object('id', u.id, 'name', u.name, 'email', u.email,
               'roleId', u."roleId", 'role', r.name, 'branchId', u."branchId", 'active', u.active) AS value
           FROM "User" u JOIN "Role" r ON r.id = u."roleId" ORDER BY u.name LIMIT 200"#,
    )
    .fetch_all(&state.pool)
    .await
    .map_err(|_| ApiError::Internal)?;
    Ok(Json(rows.into_iter().map(|row| row.get("value")).collect()))
}

async fn list_roles(State(state): State<Arc<AppState>>) -> Result<Json<Vec<Value>>, ApiError> {
    let rows = sqlx::query(
        r#"SELECT json_build_object('id', r.id, 'name', r.name, 'description', r.description,
               'rolePerms', (SELECT COALESCE(json_agg(json_build_object('permission', json_build_object('key', p.key))), '[]'::json)
                   FROM "RolePermission" rp JOIN "Permission" p ON p.id = rp."permissionId" WHERE rp."roleId" = r.id)) AS value
           FROM "Role" r ORDER BY r.name"#,
    )
    .fetch_all(&state.pool)
    .await
    .map_err(|_| ApiError::Internal)?;
    Ok(Json(rows.into_iter().map(|row| row.get("value")).collect()))
}

async fn list_permissions(
    State(state): State<Arc<AppState>>,
) -> Result<Json<Vec<Value>>, ApiError> {
    let rows = sqlx::query(
        r#"SELECT json_build_object('id', id, 'key', "key", 'label', label) AS value FROM "Permission" ORDER BY "key""#,
    )
    .fetch_all(&state.pool)
    .await
    .map_err(|_| ApiError::Internal)?;
    Ok(Json(rows.into_iter().map(|row| row.get("value")).collect()))
}

async fn auth_middleware(
    State(state): State<Arc<AppState>>,
    mut req: Request,
    next: Next,
) -> Result<axum::response::Response, ApiError> {
    let path = req.uri().path().to_string();
    if path == "/health"
        || path == "/ready"
        || (path.starts_with("/api/v1/auth/") && !path.ends_with("/me"))
    {
        return Ok(next.run(req).await);
    }
    let token = req
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "))
        .ok_or(ApiError::Unauthorized)?;
    let claims = verify_access(token, &state.jwt_secret).map_err(|_| ApiError::Unauthorized)?;
    req.extensions_mut().insert(claims.claims);
    Ok(next.run(req).await)
}

fn app(state: Arc<AppState>) -> Router {
    Router::new()
        .route(
            "/health",
            get(|| async { Json(json!({"status":"ok","service":"identity"})) }),
        )
        .route("/ready", get(|| async { Json(json!({"ready":true})) }))
        .route("/api/v1/auth/login", axum::routing::post(login))
        .route("/api/v1/auth/refresh", axum::routing::post(refresh))
        .route("/api/v1/auth/logout", axum::routing::post(logout))
        .route("/api/v1/auth/me", get(me))
        .route("/api/v1/users", get(list_users))
        .route("/api/v1/roles", get(list_roles))
        .route("/api/v1/permissions", get(list_permissions))
        .layer(middleware::from_fn_with_state(
            state.clone(),
            auth_middleware,
        ))
        .with_state(state)
}

#[tokio::main]
async fn main() {
    skyview_observability::init("identity-service");
    let url = std::env::var("DATABASE_URL").expect("DATABASE_URL required");
    let pool = sqlx::postgres::PgPoolOptions::new()
        .max_connections(3)
        .acquire_timeout(Duration::from_secs(30))
        .connect_lazy(&url)
        .expect("invalid DATABASE_URL");
    let state = Arc::new(AppState {
        pool,
        jwt_secret: std::env::var("JWT_SECRET").expect("JWT_SECRET required"),
        refresh_secret: std::env::var("JWT_REFRESH_SECRET").expect("JWT_REFRESH_SECRET required"),
    });
    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(8001);
    let listener = tokio::net::TcpListener::bind(SocketAddr::from(([0, 0, 0, 0], port)))
        .await
        .expect("failed to bind identity service");
    tracing::info!(port, "identity service listening");
    axum::serve(listener, app(state))
        .with_graceful_shutdown(shutdown())
        .await
        .expect("identity service failed");
}

async fn shutdown() {
    let _ = tokio::signal::ctrl_c().await;
}
