// rust-sports-attendance-service/src/api/trigger.rs
use actix_web::{web, HttpResponse, Responder};
use serde_json::json;
use std::sync::atomic::Ordering;

use super::AppState;
use crate::scheduler::run_generation_cycle;

pub async fn trigger_handler(data: web::Data<AppState>) -> impl Responder {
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
