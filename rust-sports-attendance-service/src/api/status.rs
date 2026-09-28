// rust-sports-attendance-service/src/api/status.rs
use actix_web::{web, HttpResponse, Responder};
use serde_json::json;
use std::sync::atomic::Ordering;

use super::AppState;

pub async fn status_handler(data: web::Data<AppState>) -> impl Responder {
    let status = &data.status;
    let is_running = status.is_running.load(Ordering::SeqCst);
    let current_student = status.current_student.read().await.clone();
    let affected_count = status.affected_count.load(Ordering::SeqCst);
    let processed_success = status.processed_success.load(Ordering::SeqCst);
    let processed_failed = status.processed_failed.load(Ordering::SeqCst);
    let last_sync = status.last_sync.read().await.map(|dt| dt.to_rfc3339());
    let last_run_duration_ms = status.last_run_duration_ms.load(Ordering::SeqCst);
    let last_error = status.last_error.read().await.clone();

    HttpResponse::Ok().json(json!({
        "is_running": is_running,
        "current_student": current_student,
        "affected_count": affected_count,
        "processed_success": processed_success,
        "processed_failed": processed_failed,
        "last_sync": last_sync,
        "last_run_duration_ms": last_run_duration_ms,
        "last_error": last_error
    }))
}
