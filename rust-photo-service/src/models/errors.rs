// src/models/errors.rs
// Centralised error type that converts into HTTP responses.

use actix_web::HttpResponse;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum AppError {
    #[error("Database error: {0}")]
    Db(#[from] sqlx::Error),

    #[error("Not found: {0}")]
    NotFound(String),

    #[error("Bad request: {0}")]
    BadRequest(String),

    #[error("Unauthorized: {0}")]
    Unauthorized(String),

    #[error("IP mismatch: {0}")]
    IpMismatch(String),

    #[allow(dead_code)]
    #[error("Rate limited: {0}")]
    RateLimited(String),

    #[error("Payload too large: {0}")]
    PayloadTooLarge(String),

    #[error("Serialization error: {0}")]
    Serde(#[from] serde_json::Error),

    #[error("Internal error: {0}")]
    Internal(#[from] anyhow::Error),
}

impl actix_web::ResponseError for AppError {
    fn error_response(&self) -> HttpResponse {
        use AppError::*;
        match self {
            IpMismatch(m) => {
                HttpResponse::build(actix_web::http::StatusCode::UNAUTHORIZED)
                    .json(serde_json::json!({
                        "error": m,
                        "code": "IP_MISMATCH",
                    }))
            }
            _ => {
                let (status, msg) = match self {
                    NotFound(m)       => (actix_web::http::StatusCode::NOT_FOUND,                    m.clone()),
                    BadRequest(m)     => (actix_web::http::StatusCode::BAD_REQUEST,                  m.clone()),
                    Unauthorized(m)   => (actix_web::http::StatusCode::UNAUTHORIZED,                 m.clone()),
                    RateLimited(m)    => (actix_web::http::StatusCode::TOO_MANY_REQUESTS,            m.clone()),
                    PayloadTooLarge(m)=> (actix_web::http::StatusCode::PAYLOAD_TOO_LARGE,            m.clone()),
                    _                 => (actix_web::http::StatusCode::INTERNAL_SERVER_ERROR, self.to_string()),
                };
                HttpResponse::build(status).json(serde_json::json!({ "error": msg }))
            }
        }
    }
}

pub type AppResult<T> = Result<T, AppError>;
