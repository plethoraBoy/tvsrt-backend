use axum::{routing::get, Json, Router};
use serde::Serialize;
use std::sync::Arc;

use crate::common::AppState;

#[derive(Serialize)]
struct StatusDto { status: &'static str }

pub fn router() -> Router<Arc<AppState>> {
    Router::new().route("/status", get(|| async { Json(StatusDto { status: "ok" }) }))
}