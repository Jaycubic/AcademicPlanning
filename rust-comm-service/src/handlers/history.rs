// src/handlers/history.rs
// Student communication history — cached per student_id.
// Uses sqlx runtime API — no compile-time DB check needed.

use actix_web::{web, HttpResponse};
use std::collections::HashMap;

use crate::{
    cache,
    handlers::AppState,
    models::{AppResult, CommLog, StudentHistoryResponse, TypeSummary},
};

const CACHE_TTL: u64 = 600; // 10 minutes

pub async fn get_student_history(
    state: web::Data<AppState>,
    path:  web::Path<String>,
) -> AppResult<HttpResponse> {
    let student_id = path.into_inner();
    let cache_key  = format!("comm:history:{}", student_id);

    let response = cache::get_or_set::<StudentHistoryResponse, _, _>(
        &state.redis, &cache_key, CACHE_TTL, || {
            let db  = state.db.clone();
            let sid = student_id.clone();
            async move {
                let logs: Vec<CommLog> = sqlx::query_as::<_, CommLog>(
                    "SELECT id, student_id, student_name, batch, snapshot_id,
                            message_type_code, message_type_label, email_subject, email_body,
                            shortfall_included, shortfall_text, sender, email_config_id,
                            sender_email, recipient_email, delivery_status, delivery_error,
                            sent_at, created_at
                     FROM app.student_communication_logs
                     WHERE student_id = $1
                     ORDER BY sent_at DESC NULLS LAST"
                )
                .bind(&sid)
                .fetch_all(&db)
                .await?;

                // Build per-type counts (no clone needed — we just iterate refs)
                let mut counts: HashMap<String, (Option<String>, i64)> = HashMap::new();
                for log in &logs {
                    let entry = counts
                        .entry(log.message_type_code.clone())
                        .or_insert((log.message_type_label.clone(), 0));
                    entry.1 += 1;
                }

                // Sort by canonical order
                let order = ["AW", "AP", "LOA"];
                let mut by_type: Vec<TypeSummary> = counts
                    .into_iter()
                    .map(|(code, (label, count))| TypeSummary { code, label, count })
                    .collect();
                by_type.sort_by_key(|t| {
                    order.iter().position(|&c| c == t.code.as_str()).unwrap_or(99)
                });

                let total = logs.len();
                Ok(StudentHistoryResponse {
                    student_id:   sid,
                    total_emails: total,
                    by_type,
                    logs,
                })
            }
        }
    ).await?;

    Ok(HttpResponse::Ok().json(response))
}
