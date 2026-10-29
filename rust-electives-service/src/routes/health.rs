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
    let auth_schema_ready = sqlx::query_scalar::<_, bool>(
        "SELECT to_regclass('app.elective_portal_auth_challenge') IS NOT NULL
            AND to_regclass('app.elective_portal_email_outbox') IS NOT NULL
            AND to_regclass('app.elective_portal_auth_event') IS NOT NULL",
    )
    .fetch_one(&state.postgres)
    .await
    .unwrap_or(false);
    let mysql_ready = sqlx::query("SELECT 1")
        .execute(&state.mysql)
        .await
        .is_ok();
    let status = if postgres_ready && auth_schema_ready && mysql_ready {
        actix_web::http::StatusCode::OK
    } else {
        actix_web::http::StatusCode::SERVICE_UNAVAILABLE
    };
    HttpResponse::build(status)
        .insert_header(("Cache-Control", "no-store"))
        .json(json!({
            "status": if postgres_ready && auth_schema_ready && mysql_ready { "ready" } else { "not_ready" },
            "dependencies": {
                "planning_database": postgres_ready,
                "identity_database": mysql_ready,
                "auth_audit_schema": auth_schema_ready
            }
        }))
}
