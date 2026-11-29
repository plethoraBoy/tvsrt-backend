use axum::{
    extract::Request,
    http::{header, Method, StatusCode},
    middleware::Next,
    response::Response,
};
use jsonwebtoken::{decode, DecodingKey, Validation};

use crate::common::auth::{Claims, CurrentRole, CurrentUser};

pub async fn auth_middleware(mut req: Request, next: Next) -> Result<Response, StatusCode> {
    let auth_header = req
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|h| h.to_str().ok())
        .unwrap_or("");
    let token = auth_header.strip_prefix("Bearer ").unwrap_or("");
    if token.is_empty() {
        return Err(StatusCode::UNAUTHORIZED);
    }
    let secret = std::env::var("JWT_SECRET").unwrap_or_else(|_| "dev-secret".to_string());
    let data = decode::<Claims>(
        token,
        &DecodingKey::from_secret(secret.as_bytes()),
        &Validation::default(),
    )
    .map_err(|_| StatusCode::UNAUTHORIZED)?;
    if data.claims.typ != "access" {
        return Err(StatusCode::UNAUTHORIZED);
    }
    req.extensions_mut().insert(CurrentUser(data.claims.sub));
    req.extensions_mut()
        .insert(CurrentRole(data.claims.role_id));
    Ok(next.run(req).await)
}

fn is_manager(role: &str) -> bool {
    matches!(role, "role-super-admin" | "role-owner" | "role-manager")
}

/// Administrative reads/writes must be enforced on the server, not only in the UI.
pub async fn admin_write_guard(req: Request, next: Next) -> Result<Response, StatusCode> {
    if req.method() == Method::GET {
        return Ok(next.run(req).await);
    }
    let role = req
        .extensions()
        .get::<CurrentRole>()
        .map(|value| value.0.as_str())
        .unwrap_or("");
    if is_manager(role) {
        Ok(next.run(req).await)
    } else {
        Err(StatusCode::FORBIDDEN)
    }
}

pub async fn auditor_guard(req: Request, next: Next) -> Result<Response, StatusCode> {
    let role = req
        .extensions()
        .get::<CurrentRole>()
        .map(|value| value.0.as_str())
        .unwrap_or("");
    if is_manager(role) || role == "role-accountant" {
        Ok(next.run(req).await)
    } else {
        Err(StatusCode::FORBIDDEN)
    }
}
