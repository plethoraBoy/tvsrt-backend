use axum::{
    extract::{Request, State},
    routing::post,
    Json, Router,
};
use bcrypt::verify;
use jsonwebtoken::{decode, encode, DecodingKey, EncodingKey, Header, Validation};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::{PgPool, Row};
use std::sync::Arc;

use crate::common::auth::{current_user_id, Claims};
use crate::common::AppState;
use crate::errors::{AppError, Result};

const ACCESS_TTL: i64 = 15 * 60;
const REFRESH_TTL: i64 = 7 * 24 * 60 * 60;

#[derive(Deserialize)]
pub struct LoginRequest {
    #[serde(alias = "email")]
    pub identifier: String,
    pub password: String,
}

#[derive(Deserialize)]
pub struct RefreshRequest {
    #[serde(rename = "refreshToken", alias = "refresh_token")]
    pub refresh_token: String,
}

#[derive(Serialize)]
pub struct TokenPair {
    #[serde(rename = "accessToken")]
    pub access_token: String,
    #[serde(rename = "refreshToken")]
    pub refresh_token: String,
}

#[derive(Serialize)]
pub struct LoginResponse {
    pub user: Value,
    #[serde(flatten)]
    pub tokens: TokenPair,
}

#[derive(Serialize)]
pub struct MeResponse {
    pub user: Value,
}

struct UserAccount {
    id: String,
    email: String,
    name: String,
    password_hash: String,
    role_id: String,
    role: String,
    branch_id: Option<String>,
    branch_name: Option<String>,
}

const USER_COLUMNS: &str = r#"SELECT u.id, u.email, u.name, u."passwordHash", u."roleId",
        r.name AS role_name, u."branchId", b.name AS branch_name
    FROM "User" u
    JOIN "Role" r ON r.id = u."roleId"
    LEFT JOIN "Branch" b ON b.id = u."branchId""#;

async fn fetch_user(pool: &PgPool, by_id: bool, value: &str) -> Result<Option<UserAccount>> {
    let where_clause = if by_id {
        r#" WHERE u.id = $1 AND u.active = true AND u."deletedAt" IS NULL"#
    } else {
        r#" WHERE (lower(u.email) = lower($1) OR lower(u.username) = lower($1))
            AND u.active = true AND u."deletedAt" IS NULL"#
    };
    let sql = format!("{USER_COLUMNS}{where_clause}");
    let row = sqlx::query(&sql)
        .bind(value)
        .fetch_optional(pool)
        .await
        .map_err(AppError::Db)?;
    Ok(row.map(|row| UserAccount {
        id: row.get("id"),
        email: row.get("email"),
        name: row.get("name"),
        password_hash: row.get("passwordHash"),
        role_id: row.get("roleId"),
        role: row.get("role_name"),
        branch_id: row.get("branchId"),
        branch_name: row.get("branch_name"),
    }))
}

async fn user_payload(pool: &PgPool, user: &UserAccount) -> Result<Value> {
    let rows = sqlx::query(
        r#"SELECT p.key FROM "Permission" p
           JOIN "RolePermission" rp ON rp."permissionId" = p.id
           WHERE rp."roleId" = $1 ORDER BY p.key"#,
    )
    .bind(&user.role_id)
    .fetch_all(pool)
    .await
    .map_err(AppError::Db)?;
    let permissions: Vec<String> = rows.iter().map(|row| row.get("key")).collect();

    Ok(json!({
        "id": user.id,
        "name": user.name,
        "email": user.email,
        "username": user.email,
        "role": user.role,
        "roleId": user.role_id,
        "branchId": user.branch_id,
        "branchName": user.branch_name,
        "permissions": permissions,
    }))
}

fn issue_tokens(state: &AppState, user: &UserAccount) -> Result<(TokenPair, Claims)> {
    let access = Claims::new(
        &user.id,
        &user.email,
        &user.role_id,
        &user.role,
        "access",
        ACCESS_TTL,
    );
    let refresh = Claims::new(
        &user.id,
        &user.email,
        &user.role_id,
        &user.role,
        "refresh",
        REFRESH_TTL,
    );
    let access_token = encode(
        &Header::default(),
        &access,
        &EncodingKey::from_secret(state.jwt_secret.as_bytes()),
    )
    .map_err(|_| AppError::Internal)?;
    let refresh_token = encode(
        &Header::default(),
        &refresh,
        &EncodingKey::from_secret(state.jwt_refresh_secret.as_bytes()),
    )
    .map_err(|_| AppError::Internal)?;
    Ok((
        TokenPair {
            access_token,
            refresh_token,
        },
        refresh,
    ))
}

async fn persist_refresh(state: &AppState, claims: &Claims) -> Result<()> {
    sqlx::query(
        r#"INSERT INTO "RefreshToken" ("jti", "userId", "expiresAt")
           VALUES ($1, $2, to_timestamp($3)::timestamp)"#,
    )
    .bind(&claims.jti)
    .bind(&claims.sub)
    .bind(claims.exp as i64)
    .execute(&state.pool)
    .await
    .map_err(AppError::Db)?;
    Ok(())
}

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/login", post(login))
        .route("/refresh", post(refresh))
        .route("/logout", post(logout))
}

async fn login(
    State(state): State<Arc<AppState>>,
    Json(req): Json<LoginRequest>,
) -> Result<Json<LoginResponse>> {
    let identifier = req.identifier.trim().to_string();
    if identifier.is_empty() || req.password.len() < 8 {
        return Err(AppError::BadRequest(
            "The email or password is incorrect.".to_string(),
        ));
    }

    let user = fetch_user(&state.pool, false, &identifier)
        .await?
        .ok_or(AppError::Unauthorized)?;
    if !verify(&req.password, &user.password_hash).unwrap_or(false) {
        return Err(AppError::Unauthorized);
    }

    let payload = user_payload(&state.pool, &user).await?;
    let (tokens, refresh_claims) = issue_tokens(&state, &user)?;
    persist_refresh(&state, &refresh_claims).await?;

    Ok(Json(LoginResponse {
        user: payload,
        tokens,
    }))
}

#[cfg(test)]
mod login_request_tests {
    use super::LoginRequest;

    #[test]
    fn login_accepts_email_or_identifier() {
        for body in [
            r#"{"email":"admin@pos.com","password":"test-password"}"#,
            r#"{"identifier":"admin@pos.com","password":"test-password"}"#,
        ] {
            let req: LoginRequest = serde_json::from_str(body).unwrap();
            assert_eq!(req.identifier, "admin@pos.com");
            assert_eq!(req.password, "test-password");
        }
    }
}

async fn refresh(
    State(state): State<Arc<AppState>>,
    Json(req): Json<RefreshRequest>,
) -> Result<Json<TokenPair>> {
    let claims = decode::<Claims>(
        &req.refresh_token,
        &DecodingKey::from_secret(state.jwt_refresh_secret.as_bytes()),
        &Validation::default(),
    )
    .map_err(|_| AppError::Unauthorized)?
    .claims;
    if claims.typ != "refresh" {
        return Err(AppError::Unauthorized);
    }

    // Claim the token atomically: a reused (rotated or revoked) token cannot
    // be claimed a second time.
    let claimed: Option<String> = sqlx::query_scalar(
        r#"UPDATE "RefreshToken" SET "revokedAt" = CURRENT_TIMESTAMP
           WHERE "jti" = $1 AND "revokedAt" IS NULL AND "expiresAt" > CURRENT_TIMESTAMP
           RETURNING "userId""#,
    )
    .bind(&claims.jti)
    .fetch_optional(&state.pool)
    .await
    .map_err(AppError::Db)?;
    if claimed.as_deref() != Some(claims.sub.as_str()) {
        return Err(AppError::Unauthorized);
    }

    let user = fetch_user(&state.pool, true, &claims.sub)
        .await?
        .ok_or(AppError::Unauthorized)?;
    let (tokens, refresh_claims) = issue_tokens(&state, &user)?;
    persist_refresh(&state, &refresh_claims).await?;

    Ok(Json(tokens))
}

async fn logout(
    State(state): State<Arc<AppState>>,
    Json(req): Json<RefreshRequest>,
) -> Result<Json<Value>> {
    if let Ok(data) = decode::<Claims>(
        &req.refresh_token,
        &DecodingKey::from_secret(state.jwt_refresh_secret.as_bytes()),
        &Validation::default(),
    ) {
        sqlx::query(
            r#"UPDATE "RefreshToken" SET "revokedAt" = CURRENT_TIMESTAMP
               WHERE "jti" = $1 AND "revokedAt" IS NULL"#,
        )
        .bind(&data.claims.jti)
        .execute(&state.pool)
        .await
        .map_err(AppError::Db)?;
    }
    Ok(Json(json!({ "success": true })))
}

pub async fn me(
    State(state): State<Arc<AppState>>,
    req: Request,
) -> Result<Json<MeResponse>> {
    let user_id = current_user_id(&req).ok_or(AppError::Unauthorized)?;
    let user = fetch_user(&state.pool, true, &user_id)
        .await?
        .ok_or(AppError::Unauthorized)?;
    Ok(Json(MeResponse {
        user: user_payload(&state.pool, &user).await?,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn token_pair_uses_web_contract() {
        let pair = TokenPair {
            access_token: "access".into(),
            refresh_token: "refresh".into(),
        };
        let value = serde_json::to_value(pair).unwrap();
        assert_eq!(value["accessToken"], "access");
        assert_eq!(value["refreshToken"], "refresh");
    }

    #[test]
    fn claims_distinguish_access_and_refresh() {
        let access = Claims::new("u", "e", "r", "Super Admin", "access", 900);
        let refresh = Claims::new("u", "e", "r", "Super Admin", "refresh", 604800);
        assert_eq!(access.typ, "access");
        assert_eq!(refresh.typ, "refresh");
        assert!(refresh.exp > access.exp);
    }
}
