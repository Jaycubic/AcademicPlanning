// rust-masterclass-service/src/models/qr.rs

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct QrCodeRow {
    pub id: i32,
    pub label: String,
    pub account_holder_name: String,
    pub upi_vpa: String,
    pub image_path: String,
    pub is_active: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ActiveQrResponse {
    pub id: i32,
    pub account_holder_name: String,
    pub upi_vpa: String,
    pub image_url: String,
}
