// rust-planning-service/src/handlers/health.rs
// Health check handler verifying server liveness (stateless mode).

use actix_web::HttpResponse;
use serde_json::json;

pub async fn health_check() -> HttpResponse {
    tracing::info!("Health check (/health) called -> returning ok");
    HttpResponse::Ok().json(json!({
        "status": "ok",
        "db": true,
        "service": "rust-planning-service",
        "version": env!("CARGO_PKG_VERSION")
    }))
}
