// rust-sports-attendance-service/src/api/trigger.rs
use actix_web::{web, HttpResponse, Responder};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::sync::atomic::Ordering;

use super::AppState;
use crate::attendance::rebuilder::rebuild_attendance_for_student;
use crate::scheduler::run_generation_cycle;

#[derive(Debug, Default, Deserialize, Serialize)]
pub struct TriggerRequest {
    pub stu_num: Option<String>,
}

pub async fn trigger_handler(
    data: web::Data<AppState>,
    body: web::Bytes,
) -> impl Responder {
    let req: TriggerRequest = serde_json::from_slice(&body).unwrap_or_default();

    // If a specific student was requested, rebuild them directly
    if let Some(stu_num) = req.stu_num {
        let trimmed_stu = stu_num.trim().to_string();
        if trimmed_stu.is_empty() {
            return HttpResponse::BadRequest().json(json!({
                "error": "stu_num cannot be empty",
                "triggered": false
            }));
        }

        let pool = data.pool.clone();
        let run_start_time = Utc::now();
        // India Standard Time (UTC + 05:30)
        let today_ist = (run_start_time + chrono::Duration::hours(5) + chrono::Duration::minutes(30)).date_naive();

        match rebuild_attendance_for_student(&pool, &trimmed_stu, today_ist).await {
            Ok(count) => {
                return HttpResponse::Ok().json(json!({
                    "message": format!("Rebuild complete for student {}", trimmed_stu),
                    "stu_num": trimmed_stu,
                    "records_created": count,
                    "triggered": true
                }));
            }
            Err(err) => {
                tracing::error!(stu_num = %trimmed_stu, ?err, "Failed single student rebuild via API");
                return HttpResponse::InternalServerError().json(json!({
                    "error": format!("Failed to rebuild attendance for {}: {}", trimmed_stu, err),
                    "triggered": false
                }));
            }
        }
    }

    // Otherwise, trigger the full incremental generation cycle
    if data.status.is_running.load(Ordering::SeqCst) {
        return HttpResponse::Conflict().json(json!({
            "message": "Generation cycle is already in progress",
            "triggered": false
        }));
    }

    let pool = data.pool.clone();
    let redis_pool = data.redis_pool.clone();
    let config = data.config.clone();
    let status = data.status.clone();

    tokio::spawn(async move {
        if let Err(err) = run_generation_cycle(&pool, &redis_pool, &config, &status).await {
            tracing::error!(?err, "Triggered generation cycle returned an error");
        }
    });

    HttpResponse::Accepted().json(json!({
        "message": "Generation cycle successfully triggered",
        "triggered": true
    }))
}
