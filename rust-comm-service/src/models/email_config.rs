// src/models/email_config.rs
// Mirrors server/models/EmailConfiguration.js

use chrono::NaiveDateTime;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

/// Full row from app.email_configurations (includes email_pass).
/// NEVER returned to the client — only used internally.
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
    pub created_at:  Option<NaiveDateTime>,
    pub updated_at:  Option<NaiveDateTime>,
}

/// Public view — email_pass is omitted before sending to Node / client.
#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct EmailConfigPublic {
    pub id:         Uuid,
    pub label:      String,
    pub email_user: String,
    pub from_name:  Option<String>,
    pub is_default: bool,
    pub is_active:  bool,
    pub created_by: Option<String>,
    pub created_at: Option<NaiveDateTime>,
}

/// Payload to create a new config (received from Node.js / admin UI).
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
