// rust-masterclass-service/src/handlers/qr.rs
// GET /api/masterclass/active-qr
// Randomly selects one active QR code uniformly from the pool of up to 3 (§5.7)

use actix_web::{web, HttpResponse};
use rand::seq::SliceRandom;
use crate::handlers::AppState;
use crate::models::errors::ServiceError;
use crate::models::qr::{ActiveQrResponse, QrCodeRow};

pub async fn get_active_qr(state: web::Data<AppState>) -> Result<HttpResponse, ServiceError> {
    let rows = sqlx::query_as::<_, QrCodeRow>(
        r#"
        SELECT id, label, account_holder_name, upi_vpa, image_path, is_active
        FROM app.sports_masterclass_qr_codes
        WHERE is_active = true
        ORDER BY id ASC
        "#
    )
    .fetch_all(&state.db)
    .await
    .map_err(|e| {
        tracing::error!("Error querying active QR codes: {}", e);
        ServiceError::Internal(format!("Database error querying QR codes: {}", e))
    })?;

    if rows.is_empty() {
        return Err(ServiceError::NotFound("No active MasterClass QR codes are currently configured.".into()));
    }

    // Pick one uniformly at random using rand
    let mut rng = rand::thread_rng();
    let chosen = rows.choose(&mut rng).expect("rows is non-empty");

    let image_url = if chosen.image_path.starts_with("http://") || chosen.image_path.starts_with("https://") {
        chosen.image_path.clone()
    } else if chosen.image_path.starts_with('/') {
        chosen.image_path.clone()
    } else {
        format!("/masterclass-qr/{}", chosen.image_path)
    };

    Ok(HttpResponse::Ok().json(ActiveQrResponse {
        id: chosen.id,
        account_holder_name: chosen.account_holder_name.clone(),
        upi_vpa: chosen.upi_vpa.clone(),
        image_url,
    }))
}
