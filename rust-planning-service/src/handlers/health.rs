// rust-planning-service/src/handlers/health.rs
// Health check handler verifying server liveness and PostgreSQL pool connectivity.

use actix_web::{web, HttpResponse};
use serde_json::json;

use crate::auth::AppState;

pub async fn health_check(state: web::Data<AppState>) -> HttpResponse {
    let db_ok = sqlx::query("SELECT 1")
        .execute(&state.db)
        .await
        .is_ok();

    if db_ok {
        HttpResponse::Ok().json(json!({
            "status": "ok",
            "db": true,
            "service": "rust-planning-service"
        }))
    } else {
        HttpResponse::ServiceUnavailable().json(json!({
            "status": "degraded",
            "db": false,
            "service": "rust-planning-service"
        }))
    }
}
