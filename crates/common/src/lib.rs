use axum::{
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use serde_json::json;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum ApiError {
    #[error("bad request: {0}")]
    BadRequest(String),
    #[error("unauthorized")]
    Unauthorized,
    #[error("forbidden")]
    Forbidden,
    #[error("not found")]
    NotFound,
    #[error("conflict: {0}")]
    Conflict(String),
    #[error("upstream unavailable: {0}")]
    Upstream(String),
    #[error("internal error")]
    Internal,
}

impl ApiError {
    pub fn status(&self) -> StatusCode {
        match self {
            Self::BadRequest(_) => StatusCode::BAD_REQUEST,
            Self::Unauthorized => StatusCode::UNAUTHORIZED,
            Self::Forbidden => StatusCode::FORBIDDEN,
            Self::NotFound => StatusCode::NOT_FOUND,
            Self::Conflict(_) => StatusCode::CONFLICT,
            Self::Upstream(_) => StatusCode::SERVICE_UNAVAILABLE,
            Self::Internal => StatusCode::INTERNAL_SERVER_ERROR,
        }
    }

    pub fn message(&self) -> String {
        match self {
            Self::BadRequest(message) | Self::Conflict(message) | Self::Upstream(message) => {
                message.clone()
            }
            Self::Unauthorized => "Authentication required.".to_string(),
            Self::Forbidden => "Permission denied.".to_string(),
            Self::NotFound => "The requested item was not found.".to_string(),
            Self::Internal => "Internal server error.".to_string(),
        }
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let status = self.status();
        let error = status.canonical_reason().unwrap_or("ERROR").to_string();
        let message = self.message();
        if status.is_server_error() {
            tracing::error!(status = status.as_u16(), error = %error, "request failed");
        }
        (
            status,
            Json(json!({ "statusCode": status.as_u16(), "message": message, "error": error })),
        )
            .into_response()
    }
}

pub type Result<T> = std::result::Result<T, ApiError>;
