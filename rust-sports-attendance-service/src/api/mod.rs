// rust-sports-attendance-service/src/api/mod.rs
pub mod health;
pub mod status;
pub mod trigger;

use actix_web::dev::ServiceRequest;
use actix_web::web::Data;
use actix_web::{middleware, web, Error, HttpResponse};
use deadpool_redis::Pool as RedisPool;
use sqlx::PgPool;
use std::sync::Arc;

use crate::config::Config;
use crate::scheduler::GenerationStatus;

#[derive(Clone)]
pub struct AppState {
    pub pool: PgPool,
    pub redis_pool: RedisPool,
    pub config: Arc<Config>,
    pub status: Arc<GenerationStatus>,
}

/// Authentication middleware enforcing X-Internal-Key header for sensitive endpoints.
pub async fn check_internal_key(
    req: ServiceRequest,
    next: middleware::Next<actix_web::body::BoxBody>,
) -> Result<actix_web::dev::ServiceResponse<actix_web::body::BoxBody>, Error> {
    // Health check endpoint is always public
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
        let resp = HttpResponse::Unauthorized()
            .json(serde_json::json!({ "error": "Unauthorized — invalid or missing internal key" }));
        return Ok(req.into_response(resp));
    }

    next.call(req).await
}

pub fn configure_routes(cfg: &mut web::ServiceConfig) {
    cfg.route("/health", web::get().to(health::health_handler))
        .service(
            web::scope("/api/sports")
                .wrap(middleware::from_fn(check_internal_key))
                .route("/status", web::get().to(status::status_handler))
                .route("/trigger", web::post().to(trigger::trigger_handler)),
        );
}
