// rust-comm-service/src/models/email_config.rs
// Mirrors server/models/EmailConfiguration.js
// created_at / updated_at are TIMESTAMPTZ — use DateTime<Utc> (sqlx chrono feature).

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

/// Full row (includes email_pass) — only used internally, NEVER sent to client.
/// Kept for future direct DB usage; suppressed dead_code since EmailAuth is
/// currently preferred for credential fetches.
#[allow(dead_code)]
#[derive(Debug, sqlx::FromRow)]
pub struct EmailConfig {
    pub id:          Uuid,
    pub label:       String,
    pub email_user:  String,
    pub email_pass:  String,
    pub from_name:   Option<String>,
    pub is_default:  bool,
    pub is_active:   bool,
    pub created_by:  Option<String>,
    pub created_at:  Option<DateTime<Utc>>,
    pub updated_at:  Option<DateTime<Utc>>,
}

/// Public view — email_pass omitted. Sent to Node.js / admin UI.
/// Must implement Deserialize so it can be stored/retrieved from Redis cache.
#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct EmailConfigPublic {
    pub id:         Uuid,
    pub label:      String,
    pub email_user: String,
    pub from_name:  Option<String>,
    pub is_default: bool,
    pub is_active:  bool,
    pub created_by: Option<String>,
    pub created_at: Option<DateTime<Utc>>,
}

/// Payload to create a new config.
#[derive(Debug, Deserialize)]
pub struct CreateEmailConfigRequest {
    pub label:      String,
    pub email_user: String,
    pub email_pass: String,
    pub from_name:  Option<String>,
    pub is_default: Option<bool>,
    pub created_by: Option<String>,
}

/// Payload to update label / from_name / is_active.
#[derive(Debug, Deserialize)]
pub struct UpdateEmailConfigRequest {
    pub label:     Option<String>,
    pub from_name: Option<String>,
    pub is_active: Option<bool>,
}

/// Internal-use struct for fetching SMTP credentials only.
#[derive(Debug, sqlx::FromRow)]
pub struct EmailAuth {
    pub id:         Uuid,
    pub email_user: String,
    pub email_pass: String,
    pub from_name:  Option<String>,
}
