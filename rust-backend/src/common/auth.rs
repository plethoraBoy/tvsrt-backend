use axum::extract::Request;

use axum::http::StatusCode;

pub fn current_user_id(req: &Request) -> Option<String> {
    req.extensions().get::<String>().cloned()
}

pub fn current_role_id(req: &Request) -> Option<String> {
    req.extensions().get::<String>().cloned()
}

pub fn require_role(req: &Request, allowed: &[&str]) -> Result<(), StatusCode> {
    let role = current_role_id(req).unwrap_or_default();
    if allowed.contains(&role.as_str()) {
        Ok(())
    } else {
        Err(StatusCode::FORBIDDEN)
    }
}