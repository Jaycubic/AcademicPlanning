// rust-planning-service/src/auth.rs
// Middleware authenticating internal calls from Node.js proxy via X-Internal-Key header.

use actix_web::dev::{ServiceRequest, ServiceResponse};
use actix_web::web::Data;
use actix_web::{middleware, Error, HttpResponse};
use std::sync::Arc;

use crate::config::Config;

#[derive(Clone)]
pub struct AppState {
    #[cfg(feature = "database")]
    pub db: Option<sqlx::PgPool>,
    pub config: Arc<Config>,
}

pub async fn check_internal_key(
    req: ServiceRequest,
    next: middleware::Next<actix_web::body::BoxBody>,
) -> Result<ServiceResponse<actix_web::body::BoxBody>, Error> {
    // Health endpoint is always public
    if req.path() == "/health" {
        return next.call(req).await;
    }

    let key = req
        .headers()
        .get("x-internal-key")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");

    let expected = req
        .app_data::<Data<AppState>>()
        .map(|s| s.config.internal_api_key.as_str())
        .unwrap_or("");

    if key.is_empty() || key != expected {
        tracing::warn!(
            path = req.path(),
            key_provided = !key.is_empty(),
            expected_empty = expected.is_empty(),
            "Unauthorized internal request: invalid x-internal-key header"
        );
        let resp = HttpResponse::Unauthorized().json(serde_json::json!({
            "error": "Unauthorized — invalid internal key",
            "code": "UNAUTHORIZED"
        }));
        return Ok(req.into_response(resp));
    }

    tracing::info!(path = req.path(), "Authorized internal request");
    next.call(req).await
}
