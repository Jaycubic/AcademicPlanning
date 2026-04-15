// src/models/comm_log.rs
// Mirrors server/models/StudentCommunicationLog.js
// sent_at / created_at are TIMESTAMPTZ — use DateTime<Utc> (sqlx chrono feature).

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

/// Full row from app.student_communication_logs
#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct CommLog {
    pub id:                  Uuid,
    pub student_id:          String,
    pub student_name:        String,
    pub batch:               String,
    pub snapshot_id:         Uuid,
    pub message_type_code:   String,
    pub message_type_label:  Option<String>,
    pub email_subject:       String,
    pub email_body:          String,
    pub shortfall_included:  bool,
    pub shortfall_text:      Option<String>,
    pub sender:              Option<String>,
    pub email_config_id:     Option<Uuid>,
    pub sender_email:        Option<String>,
    pub recipient_email:     String,
    pub delivery_status:     String,
    pub delivery_error:      Option<String>,
    pub sent_at:             Option<DateTime<Utc>>,
    pub created_at:          Option<DateTime<Utc>>,
}

/// Request body sent by Node.js when requesting an email send.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SendEmailRequest {
    pub student_id:         String,
    pub student_name:       String,
    pub batch:              String,
    pub snapshot_id:        Uuid,
    pub message_type_code:  String,
    pub message_type_label: Option<String>,
    pub email_subject:      String,
    pub email_body:         String,
    pub shortfall_included: bool,
    pub shortfall_text:     Option<String>,
    pub sender:             Option<String>,
    pub email_config_id:    Option<Uuid>,
    pub recipient_email:    String,
}

/// Response from the send endpoint.
#[derive(Debug, Serialize, Deserialize)]
pub struct SendEmailResponse {
    pub success:         bool,
    pub log_id:          Uuid,
    pub delivery_status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error:           Option<String>,
}

/// Per-type summary (count only — detailed logs are in the top-level `logs` array)
#[derive(Debug, Serialize, Deserialize)]
pub struct TypeSummary {
    pub code:  String,
    pub label: Option<String>,
    pub count: i64,
}

/// Full response for GET /history/:student_id
#[derive(Debug, Serialize, Deserialize)]
pub struct StudentHistoryResponse {
    pub student_id:   String,
    pub total_emails: usize,
    pub by_type:      Vec<TypeSummary>,
    pub logs:         Vec<CommLog>,
}
