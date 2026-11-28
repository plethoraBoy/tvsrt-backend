use axum::Router;
use std::sync::Arc;
use crate::common::AppState;

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
}

