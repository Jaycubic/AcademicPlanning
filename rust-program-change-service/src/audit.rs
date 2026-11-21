use crate::errors::ApiError;
use serde_json::Value;
use sqlx::{Postgres, Transaction};

pub async fn log_event(
    tx: &mut Transaction<'_, Postgres>,
    request_id: Option<uuid::Uuid>,
    actor_type: &str, // "STUDENT" | "STAFF" | "SYSTEM"
    actor_id: &str,
    event_type: &str, // one of the CHECK values in the migration
    details: Value,
) -> Result<(), ApiError> {
    sqlx::query(
        "INSERT INTO app.pc_audit_event (request_id, actor_type, actor_id, event_type, details)
         VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(request_id)
    .bind(actor_type)
    .bind(actor_id)
    .bind(event_type)
    .bind(details)
    .execute(&mut **tx)
    .await?;
    Ok(())
}
