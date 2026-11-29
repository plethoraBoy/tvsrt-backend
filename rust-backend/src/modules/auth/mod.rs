use axum::{extract::State, routing::post, Json, Router};
use bcrypt::verify;
use jsonwebtoken::{encode, EncodingKey, Header};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::sync::Arc;

use crate::common::AppState;
use crate::errors::{AppError, Result};

#[derive(Deserialize)]
pub struct LoginRequest {
    #[serde(alias = "identifier")]
    pub email: String,
    pub password: String,
}

#[derive(Serialize)]
pub struct LoginResponse {
    pub access_token: String,
    pub user: serde_json::Value,
}

#[derive(Serialize, Deserialize)]
struct Claims {
    sub: String,
    email: String,
    role_id: String,
    exp: usize,
}

pub fn router() -> Router<Arc<AppState>> {
    Router::new().route("/login", post(login))
}

async fn login(
    State(state): State<Arc<AppState>>,
    Json(req): Json<LoginRequest>,
) -> Result<Json<LoginResponse>> {
    let row = sqlx::query("SELECT id, email, name, passwordHash, roleId FROM \"User\" WHERE email = $1")
        .bind(&req.email)
        .fetch_optional(&state.pool)
        .await
        .map_err(AppError::Db)?
        .ok_or(AppError::Unauthorized)?;

    let password_hash: String = row.get("passwordHash");
    if !verify(&req.password, &password_hash).unwrap_or(false) {
        return Err(AppError::Unauthorized);
    }

    let user_id: String = row.get("id");
    let email: String = row.get("email");
    let name: String = row.get("name");
    let role_id: String = row.get("roleId");

    let exp = (chrono::Utc::now() + chrono::Duration::hours(24)).timestamp() as usize;
    let claims = Claims { sub: user_id.clone(), email: email.clone(), role_id: role_id.clone(), exp };
    let token = encode(&Header::default(), &claims, &EncodingKey::from_secret(state.jwt_secret.as_bytes()))
        .map_err(|_| AppError::Internal)?;

    Ok(Json(LoginResponse {
        access_token: token,
        user: serde_json::json!({"id": user_id, "email": email, "name": name, "roleId": role_id}),
    }))
}

#[cfg(test)]
mod tests {
    use super::LoginRequest;

    #[test]
    fn login_accepts_email_or_identifier() {
        for body in [
            r#"{"email":"admin@pos.com","password":"test-password"}"#,
            r#"{"identifier":"admin@pos.com","password":"test-password"}"#,
        ] {
            let req: LoginRequest = serde_json::from_str(body).unwrap();
            assert_eq!(req.email, "admin@pos.com");
            assert_eq!(req.password, "test-password");
        }
    }
}