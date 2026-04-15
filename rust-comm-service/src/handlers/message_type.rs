// src/handlers/message_type.rs
// Returns active message types. Cached in Redis for 1 hour.

use actix_web::{web, HttpResponse};
use crate::{cache, handlers::AppState, models::{AppResult, MessageType}};

const CACHE_KEY: &str = "comm:message_types";

pub async fn list(state: web::Data<AppState>) -> AppResult<HttpResponse> {
    let ttl = state.config.cache_ttl_secs;

    let types = cache::get_or_set(&state.redis, CACHE_KEY, ttl, || async {
        let rows = sqlx::query_as!(
            MessageType,
            r#"SELECT id, code, label, default_subject, default_body,
                      is_active, sort_order, created_at, updated_at
               FROM app.communication_message_types
               WHERE is_active = true
               ORDER BY sort_order ASC"#
        )
        .fetch_all(&state.db)
        .await?;
        Ok(rows)
    })
    .await?;

    Ok(HttpResponse::Ok().json(types))
}
