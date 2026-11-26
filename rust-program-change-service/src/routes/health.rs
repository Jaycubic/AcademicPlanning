use actix_web::{web, HttpResponse};
use serde_json::json;

use crate::state::AppState;

pub async fn health() -> HttpResponse {
    HttpResponse::Ok()
        .insert_header(("Cache-Control", "no-store"))
        .json(json!({"status":"ok","service":"rust-program-change-service","version":env!("CARGO_PKG_VERSION")}))
}

pub async fn ready(state: web::Data<AppState>) -> HttpResponse {
    let postgres_ready = sqlx::query("SELECT 1")
        .execute(&state.postgres)
        .await
        .is_ok();
    let schema_ready = sqlx::query_scalar::<_, bool>(
        "SELECT to_regclass('app.pc_request') IS NOT NULL
            AND to_regclass('app.pc_policy') IS NOT NULL
            AND to_regclass('app.pc_pool') IS NOT NULL
            AND to_regclass('app.pc_window') IS NOT NULL
            AND to_regclass('app.pc_vote') IS NOT NULL",
    )
    .fetch_one(&state.postgres)
    .await
    .unwrap_or(false);
    let status = if postgres_ready && schema_ready {
        actix_web::http::StatusCode::OK
    } else {
        actix_web::http::StatusCode::SERVICE_UNAVAILABLE
    };
    HttpResponse::build(status)
        .insert_header(("Cache-Control", "no-store"))
        .json(json!({
            "status": if postgres_ready && schema_ready { "ready" } else { "not_ready" },
            "dependencies": {
                "planning_database": postgres_ready,
                "program_change_schema": schema_ready
            }
        }))
}
