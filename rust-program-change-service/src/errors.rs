use actix_web::{http::StatusCode, HttpResponse, ResponseError};
use serde::Serialize;
use thiserror::Error;
use uuid::Uuid;

#[derive(Debug, Error)]
pub enum ApiError {
    #[error("{0}")]
    BadRequest(&'static str),
    #[error("{0}")]
    Unauthorized(&'static str),
    #[error("{0}")]
    Forbidden(&'static str),
    #[error("{0}")]
    NotFound(&'static str),
    #[error("{0}")]
    Conflict(&'static str),
    #[error("{0}")]
    Validation(&'static str),
    #[error("{0}")]
    RateLimited(&'static str),
    #[error("Service unavailable")]
    Unavailable,
    #[error("Internal server error")]
    Internal,
}

#[derive(Serialize)]
struct ErrorEnvelope<'a> {
    error: ErrorBody<'a>,
}

#[derive(Serialize)]
struct ErrorBody<'a> {
    code: &'static str,
    message: &'a str,
    request_id: String,
}

impl ResponseError for ApiError {
    fn status_code(&self) -> StatusCode {
        match self {
            Self::BadRequest(_) => StatusCode::BAD_REQUEST,
            Self::Unauthorized(_) => StatusCode::UNAUTHORIZED,
            Self::Forbidden(_) => StatusCode::FORBIDDEN,
            Self::NotFound(_) => StatusCode::NOT_FOUND,
            Self::Conflict(_) => StatusCode::CONFLICT,
            Self::Validation(_) => StatusCode::UNPROCESSABLE_ENTITY,
            Self::RateLimited(_) => StatusCode::TOO_MANY_REQUESTS,
            Self::Unavailable => StatusCode::SERVICE_UNAVAILABLE,
            Self::Internal => StatusCode::INTERNAL_SERVER_ERROR,
        }
    }

    fn error_response(&self) -> HttpResponse {
        let (code, message) = match self {
            Self::BadRequest(message) => ("INVALID_REQUEST", *message),
            Self::Unauthorized(message) => ("SESSION_REQUIRED", *message),
            Self::Forbidden(message) => ("FORBIDDEN", *message),
            Self::NotFound(message) => ("NOT_FOUND", *message),
            Self::Conflict(message) => ("CONFLICT", *message),
            Self::Validation(message) => ("VALIDATION_FAILED", *message),
            Self::RateLimited(message) => ("RATE_LIMITED", *message),
            Self::Unavailable => ("PORTAL_TEMPORARILY_UNAVAILABLE", "Service temporarily unavailable"),
            Self::Internal => ("INTERNAL_ERROR", "An unexpected error occurred"),
        };
        HttpResponse::build(self.status_code())
            .insert_header(("Cache-Control", "no-store"))
            .json(ErrorEnvelope {
                error: ErrorBody {
                    code,
                    message,
                    request_id: Uuid::new_v4().to_string(),
                },
            })
    }
}

impl From<sqlx::Error> for ApiError {
    fn from(error: sqlx::Error) -> Self {
        tracing::error!(error_kind = ?error, "Database operation failed");
        match error {
            sqlx::Error::PoolTimedOut | sqlx::Error::PoolClosed | sqlx::Error::Io(_) => {
                Self::Unavailable
            }
            sqlx::Error::Database(ref database_error)
                if matches!(database_error.code().as_deref(), Some("40001" | "40P01")) =>
            {
                Self::Conflict("Another request changed this data. Refresh and try again.")
            }
            _ => Self::Internal,
        }
    }
}
