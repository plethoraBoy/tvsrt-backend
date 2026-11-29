use axum::{
    extract::Request,
    http::{header, Method, StatusCode},
    middleware::Next,
    response::Response,
};
use jsonwebtoken::{decode, DecodingKey, Validation};

use crate::common::auth::{Claims, CurrentRole, CurrentRoleName, CurrentUser};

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
    req.extensions_mut()
        .insert(CurrentRoleName(data.claims.role));
    Ok(next.run(req).await)
}

fn is_manager(role_id: &str, role_name: &str) -> bool {
    // Live databases use generated role IDs, so match on both the ID and the
    // human-readable role name carried in the JWT claims.
    let name = role_name.to_ascii_lowercase();
    matches!(
        role_id,
        "role-super-admin"
            | "role-superadmin"
            | "role_superadmin_001"
            | "role-owner"
            | "role-owner-001"
            | "role_manager_001"
            | "role-manager"
            | "1000"
    ) || matches!(
        name.as_str(),
        "super admin" | "admin" | "owner" | "restaurant owner" | "branch manager" | "manager"
    )
}

fn role_context(req: &Request) -> (&str, &str) {
    let id = req
        .extensions()
        .get::<CurrentRole>()
        .map(|value| value.0.as_str())
        .unwrap_or("");
    let name = req
        .extensions()
        .get::<CurrentRoleName>()
        .map(|value| value.0.as_str())
        .unwrap_or("");
    (id, name)
}

/// Administrative reads/writes must be enforced on the server, not only in the UI.
pub async fn admin_write_guard(req: Request, next: Next) -> Result<Response, StatusCode> {
    if req.method() == Method::GET {
        return Ok(next.run(req).await);
    }
    let (id, name) = role_context(&req);
    if is_manager(id, name) {
        Ok(next.run(req).await)
    } else {
        Err(StatusCode::FORBIDDEN)
    }
}

pub async fn auditor_guard(req: Request, next: Next) -> Result<Response, StatusCode> {
    let (id, name) = role_context(&req);
    if is_manager(id, name) || id == "role-accountant" || name.eq_ignore_ascii_case("accountant") {
        Ok(next.run(req).await)
    } else {
        Err(StatusCode::FORBIDDEN)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_live_admin_roles() {
        assert!(is_manager("1000", "Admin"));
        assert!(is_manager("role_superadmin_001", "Super Admin"));
        assert!(is_manager("role_manager_001", "Branch Manager"));
        assert!(!is_manager("role_cashier_001", "Cashier"));
    }
}
