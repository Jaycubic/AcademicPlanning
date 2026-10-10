// rust-planning-service/src/errors.rs
// Application-wide error types returning standard JSON responses for Node proxy.

use actix_web::{http::StatusCode, HttpResponse, ResponseError};
use serde_json::json;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum AppError {
    #[error("Bad request: {0}")]
    BadRequest(String),

    #[error("Not found: {0}")]
    NotFound(String),

    #[error("Conflict: {0}")]
    Conflict(String),

    #[error("Conflict: {msg}")]
    ConflictWithCode { msg: String, code: String },

    #[cfg(feature = "database")]
    #[error("Database error: {0}")]
    Db(#[from] sqlx::Error),

    #[error("Internal error: {0}")]
    Internal(String),
}

impl ResponseError for AppError {
    fn status_code(&self) -> StatusCode {
        match self {
            AppError::BadRequest(_) => StatusCode::BAD_REQUEST,
            AppError::NotFound(_) => StatusCode::NOT_FOUND,
            AppError::Conflict(_) | AppError::ConflictWithCode { .. } => StatusCode::CONFLICT,
            #[cfg(feature = "database")]
            AppError::Db(_) => StatusCode::INTERNAL_SERVER_ERROR,
            AppError::Internal(_) => StatusCode::INTERNAL_SERVER_ERROR,
        }
    }

    fn error_response(&self) -> HttpResponse {
        let (code, msg) = match self {
            AppError::BadRequest(msg) => ("BAD_REQUEST", msg.clone()),
            AppError::NotFound(msg) => ("NOT_FOUND", msg.clone()),
            AppError::Conflict(msg) => ("CONFLICT", msg.clone()),
            AppError::ConflictWithCode { msg, code } => (code.as_str(), msg.clone()),
            #[cfg(feature = "database")]
            AppError::Db(err) => {
                tracing::error!(error = %err, "Database error");
                ("DB", err.to_string())
            }
            AppError::Internal(msg) => {
                tracing::error!(error = %msg, "Internal error");
                ("INTERNAL", msg.clone())
            }
        };

        HttpResponse::build(self.status_code()).json(json!({
            "error": msg,
            "code": code,
        }))
    }
}

/// Stateless planning engine error - does not depend on database.
/// Used by the new /v1/sectioning/plan endpoint.
#[derive(Debug, Error)]
pub enum PlanningEngineError {
    #[error("Invalid request: {0}")]
    InvalidRequest(String),

    #[error("Computation error: {0}")]
    ComputationError(String),

    #[error("Validation error: {0}")]
    ValidationError(String),
}

impl ResponseError for PlanningEngineError {
    fn status_code(&self) -> StatusCode {
        match self {
            PlanningEngineError::InvalidRequest(_) => StatusCode::BAD_REQUEST,
            PlanningEngineError::ComputationError(_) => StatusCode::INTERNAL_SERVER_ERROR,
            PlanningEngineError::ValidationError(_) => StatusCode::BAD_REQUEST,
        }
    }

    fn error_response(&self) -> HttpResponse {
        let (code, msg) = match self {
            PlanningEngineError::InvalidRequest(msg) => ("INVALID_SECTIONING_INPUT", msg.clone()),
            PlanningEngineError::ComputationError(msg) => ("COMPUTATION_ERROR", msg.clone()),
            PlanningEngineError::ValidationError(msg) => ("VALIDATION_ERROR", msg.clone()),
        };

        HttpResponse::build(self.status_code()).json(json!({
            "error": msg,
            "code": code,
        }))
    }
}
