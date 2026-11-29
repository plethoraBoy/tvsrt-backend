use axum::{http::StatusCode, response::{IntoResponse, Response}, Json};
use serde_json::json;
use thiserror::Error;

#[derive(Error, Debug)]
pub enum AppError {
    #[error("not found")]
    NotFound,
    #[error("unauthorized")]
    Unauthorized,
    #[error("forbidden")]
    Forbidden,
    #[error("bad request: {0}")]
    BadRequest(String),
    #[error("internal error")]
    Internal,
    #[error("database error: {0}")]
    Db(#[from] sqlx::Error),
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        let (status, msg): (StatusCode, String) = match self {
            AppError::NotFound => (StatusCode::NOT_FOUND, "The requested item was not found.".to_string()),
            AppError::Unauthorized => (StatusCode::UNAUTHORIZED, "Unauthorized.".to_string()),
            AppError::Forbidden => (StatusCode::FORBIDDEN, "Forbidden.".to_string()),
            AppError::BadRequest(m) => (StatusCode::BAD_REQUEST, m),
            AppError::Internal => (StatusCode::INTERNAL_SERVER_ERROR, "Internal server error.".to_string()),
            AppError::Db(ref error) => {
                tracing::error!("database error: {error}");
                (StatusCode::INTERNAL_SERVER_ERROR, "Database error.".to_string())
            }
        };
        (status, Json(json!({"statusCode": status.as_u16(), "message": msg, "error": status.canonical_reason().unwrap_or("ERROR")}))).into_response()
    }
}

pub type Result<T> = std::result::Result<T, AppError>;