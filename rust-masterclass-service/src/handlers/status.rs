// rust-masterclass-service/src/handlers/status.rs
// GET /api/masterclass/status
// Returns whether registration window is open, current fee, and window timestamps (§5.4)

use actix_web::{web, HttpResponse};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use crate::handlers::AppState;
use crate::models::errors::ServiceError;

#[derive(Debug, Serialize, Deserialize)]
pub struct RegistrationStatusResponse {
    pub is_open: bool,
    pub opens_at: Option<String>,
    pub closes_at: Option<String>,
    pub emergency_override_active: bool,
    pub current_fee: String,
}

#[derive(Debug, sqlx::FromRow)]
struct SettingsRow {
    #[allow(dead_code)]
    pub id: i32,
    pub opens_at: DateTime<Utc>,
    pub closes_at: DateTime<Utc>,
    pub regular_fee_str: String,
    pub emergency_fee_str: String,
    pub emergency_override_active: bool,
}

pub async fn get_status(state: web::Data<AppState>) -> Result<HttpResponse, ServiceError> {
    // Attempt to query database settings
    let query_result = sqlx::query_as::<_, SettingsRow>(
        r#"
        SELECT
            id,
            opens_at,
            closes_at,
            regular_fee::text AS regular_fee_str,
            emergency_fee::text AS emergency_fee_str,
            emergency_override_active
        FROM app.sports_masterclass_registration_settings
        WHERE id = 1
        "#
    )
    .fetch_optional(&state.db)
    .await
    .map_err(|e| {
        tracing::error!("Error querying registration settings: {}", e);
        ServiceError::Internal(format!("Database error querying settings: {}", e))
    })?;

    if let Some(settings) = query_result {
        let now = Utc::now();
        let in_window = now >= settings.opens_at && now <= settings.closes_at;
        let is_open = settings.emergency_override_active || in_window;
        let current_fee = if settings.emergency_override_active {
            settings.emergency_fee_str
        } else {
            settings.regular_fee_str
        };

        Ok(HttpResponse::Ok().json(RegistrationStatusResponse {
            is_open,
            opens_at: Some(settings.opens_at.to_rfc3339()),
            closes_at: Some(settings.closes_at.to_rfc3339()),
            emergency_override_active: settings.emergency_override_active,
            current_fee,
        }))
    } else {
        // Fallback default if not seeded yet
        Ok(HttpResponse::Ok().json(RegistrationStatusResponse {
            is_open: false,
            opens_at: None,
            closes_at: None,
            emergency_override_active: false,
            current_fee: "200.00".into(),
        }))
    }
}
