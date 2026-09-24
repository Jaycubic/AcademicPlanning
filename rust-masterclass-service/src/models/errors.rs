// rust-masterclass-service/src/models/errors.rs

use actix_web::{HttpResponse, ResponseError};
use serde::Serialize;
use std::fmt;

#[derive(Debug, Serialize)]
pub struct ApiErrorResponse {
    pub error: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub code: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub new_qr: Option<super::qr::ActiveQrResponse>,
}

#[derive(Debug)]
pub enum ServiceError {
    BadRequest(String),
    NotFound(String),
    Conflict(String),
    Closed(String),
    StaleQr(super::qr::ActiveQrResponse),
    Internal(String),
}

impl fmt::Display for ServiceError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            ServiceError::BadRequest(msg) => write!(f, "Bad Request: {}", msg),
            ServiceError::NotFound(msg) => write!(f, "Not Found: {}", msg),
            ServiceError::Conflict(msg) => write!(f, "Conflict: {}", msg),
            ServiceError::Closed(msg) => write!(f, "Closed: {}", msg),
            ServiceError::StaleQr(_) => write!(f, "QR Stale"),
            ServiceError::Internal(msg) => write!(f, "Internal Error: {}", msg),
        }
    }
}

impl ResponseError for ServiceError {
    fn error_response(&self) -> HttpResponse {
        match self {
            ServiceError::BadRequest(msg) => HttpResponse::BadRequest().json(ApiErrorResponse {
                error: msg.clone(),
                code: None,
                new_qr: None,
            }),
            ServiceError::NotFound(msg) => HttpResponse::NotFound().json(ApiErrorResponse {
                error: msg.clone(),
                code: None,
                new_qr: None,
            }),
            ServiceError::Conflict(msg) => HttpResponse::Conflict().json(ApiErrorResponse {
                error: msg.clone(),
                code: None,
                new_qr: None,
            }),
            ServiceError::Closed(msg) => HttpResponse::Forbidden().json(ApiErrorResponse {
                error: msg.clone(),
                code: Some("REGISTRATION_CLOSED".into()),
                new_qr: None,
            }),
            ServiceError::StaleQr(new_qr) => HttpResponse::Conflict().json(ApiErrorResponse {
                error: "The payment QR code has expired or rotated. Please use the updated QR code.".into(),
                code: Some("QR_STALE".into()),
                new_qr: Some(new_qr.clone()),
            }),
            ServiceError::Internal(msg) => HttpResponse::InternalServerError().json(ApiErrorResponse {
                error: msg.clone(),
                code: None,
                new_qr: None,
            }),
        }
    }
}
