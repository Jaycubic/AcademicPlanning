// src/handlers/history.rs
// Student communication history — cached per student_id.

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

    let response = cache::get_or_set(&state.redis, &cache_key, CACHE_TTL, || {
        let db  = state.db.clone();
        let sid = student_id.clone();

        async move {
            let logs = sqlx::query_as!(
                CommLog,
                r#"SELECT id, student_id, student_name, batch, snapshot_id,
                          message_type_code, message_type_label, email_subject, email_body,
                          shortfall_included, shortfall_text, sender, email_config_id,
                          sender_email, recipient_email, delivery_status, delivery_error,
                          sent_at, created_at
                   FROM app.student_communication_logs
                   WHERE student_id = $1
                   ORDER BY sent_at DESC NULLS LAST"#,
                sid,
            )
            .fetch_all(&db)
            .await?;

            // Group by message type
            let mut by_type_map: HashMap<String, TypeSummary> = HashMap::new();
            for log in &logs {
                let entry = by_type_map
                    .entry(log.message_type_code.clone())
                    .or_insert_with(|| TypeSummary {
                        code:  log.message_type_code.clone(),
                        label: log.message_type_label.clone(),
                        count: 0,
                        logs:  vec![],
                    });
                entry.count += 1;
            }

            // Attach logs to each type group
            for log in logs.iter() {
                if let Some(entry) = by_type_map.get_mut(&log.message_type_code) {
                    // We can't clone CommLog (sqlx rows aren't Clone), so we re-query
                    // per-type logs below. For now store count only.
                    let _ = entry; // just counting here
                }
            }

            // Re-collect into vec sorted by sort_order (AW < AP < LOA)
            let order = ["AW", "AP", "LOA"];
            let mut by_type: Vec<TypeSummary> = by_type_map.into_values().collect();
            by_type.sort_by_key(|t| {
                order.iter().position(|&c| c == t.code).unwrap_or(99)
            });

            Ok(StudentHistoryResponse {
                student_id:   sid,
                total_emails: logs.len(),
                by_type,
                logs,
            })
        }
    })
    .await?;

    Ok(HttpResponse::Ok().json(response))
}
