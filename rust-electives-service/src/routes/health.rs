use actix_web::{web, HttpResponse};
use serde_json::json;

use crate::state::AppState;

pub async fn health() -> HttpResponse {
    HttpResponse::Ok()
        .insert_header(("Cache-Control", "no-store"))
        .json(json!({"status":"ok","service":"rust-electives-service","version":env!("CARGO_PKG_VERSION")}))
}

pub async fn ready(state: web::Data<AppState>) -> HttpResponse {
    let postgres_ready = sqlx::query("SELECT 1")
        .execute(&state.postgres)
        .await
        .is_ok();
    let mysql_ready = sqlx::query("SELECT 1")
        .execute(&state.mysql)
        .await
        .is_ok();
    let status = if postgres_ready && mysql_ready {
        actix_web::http::StatusCode::OK
    } else {
        actix_web::http::StatusCode::SERVICE_UNAVAILABLE
    };
    HttpResponse::build(status)
        .insert_header(("Cache-Control", "no-store"))
        .json(json!({
            "status": if postgres_ready && mysql_ready { "ready" } else { "not_ready" },
            "dependencies": {
                "planning_database": postgres_ready,
                "identity_database": mysql_ready
            }
        }))
}
