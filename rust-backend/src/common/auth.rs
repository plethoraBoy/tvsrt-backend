use axum::extract::Request;
use axum::http::StatusCode;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Claims {
    pub sub: String,
    pub email: String,
    pub role_id: String,
    pub role: String,
    pub typ: String,
    pub jti: String,
    pub exp: usize,
}

impl Claims {
    pub fn new(
        sub: &str,
        email: &str,
        role_id: &str,
        role: &str,
        typ: &str,
        ttl_seconds: i64,
    ) -> Self {
        Self {
            sub: sub.to_string(),
            email: email.to_string(),
            role_id: role_id.to_string(),
            role: role.to_string(),
            typ: typ.to_string(),
            jti: Uuid::new_v4().to_string(),
            exp: (Utc::now() + chrono::Duration::seconds(ttl_seconds)).timestamp() as usize,
        }
    }
}

#[derive(Clone)]
pub struct CurrentUser(pub String);
#[derive(Clone)]
pub struct CurrentRole(pub String);
#[derive(Clone)]
pub struct CurrentRoleName(pub String);

pub fn current_user_id(req: &Request) -> Option<String> {
    req.extensions().get::<CurrentUser>().map(|value| value.0.clone())
}

pub fn current_role_id(req: &Request) -> Option<String> {
    req.extensions().get::<CurrentRole>().map(|value| value.0.clone())
}

pub fn require_role(req: &Request, allowed: &[&str]) -> Result<(), StatusCode> {
    let role = current_role_id(req).unwrap_or_default();
    if allowed.contains(&role.as_str()) {
        Ok(())
    } else {
        Err(StatusCode::FORBIDDEN)
    }
}
