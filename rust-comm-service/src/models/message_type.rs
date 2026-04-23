// rust-comm-service/src/models/message_type.rs
// Mirrors server/models/CommunicationMessageType.js
// Timestamp columns in app.communication_message_types are TIMESTAMPTZ — use DateTime<Utc>.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct MessageType {
    pub id:              Uuid,
    pub code:            String,
    pub label:           String,
    pub default_subject: Option<String>,
    pub default_body:    Option<String>,
    pub is_active:       bool,
    pub sort_order:      i32,
    pub created_at:      Option<DateTime<Utc>>,
    pub updated_at:      Option<DateTime<Utc>>,
}
