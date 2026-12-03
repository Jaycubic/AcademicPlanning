// src/models/errors.rs
// Centralised error type that converts into HTTP responses.
// Redis pool errors go through anyhow::Error (via the Internal variant)
// since deadpool's error type paths differ across versions.

use actix_web::HttpResponse;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum AppError {
    #[error("Database error: {0}")]
    Db(#[from] sqlx::Error),

    #[error("Email send error: {0}")]
    Email(String),

    #[error("Not found: {0}")]
    NotFound(String),

    #[error("Bad request: {0}")]
    BadRequest(String),

    #[error("Serialization error: {0}")]
    Serde(#[from] serde_json::Error),

    #[error("Internal error: {0}")]
    Internal(#[from] anyhow::Error),
}

impl actix_web::ResponseError for AppError {
    fn error_response(&self) -> HttpResponse {
        use AppError::*;
        let (status, msg) = match self {
            NotFound(m)   => (actix_web::http::StatusCode::NOT_FOUND,                    m.clone()),
            BadRequest(m) => (actix_web::http::StatusCode::BAD_REQUEST,                  m.clone()),
            // The technical reason goes to the log; the caller gets a plain-language explanation.
            Email(m)      => {
                tracing::error!(error = %m, "Email delivery failed");
                (actix_web::http::StatusCode::BAD_GATEWAY,
                 crate::mail_security::friendly_mail_error(m).to_string())
            }
            _             => (actix_web::http::StatusCode::INTERNAL_SERVER_ERROR, self.to_string()),
        };
        HttpResponse::build(status).json(serde_json::json!({ "error": msg }))
    }
}

pub type AppResult<T> = Result<T, AppError>;
