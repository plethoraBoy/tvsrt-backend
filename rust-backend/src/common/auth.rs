use axum::extract::Request;

pub fn current_user_id(req: &Request) -> Option<String> {
    req.extensions().get::<String>().cloned()
}

pub fn current_role_id(req: &Request) -> Option<String> {
    // role_id stored as second string extension; simple approach
    req.extensions().get::<String>().cloned()
}