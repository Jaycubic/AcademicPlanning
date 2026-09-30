// rust-masterclass-service/src/handlers/mod.rs

pub mod status;
pub mod lookup;
pub mod qr;
pub mod register;
pub mod upload_screenshot;

use std::sync::Arc;
use sqlx::PgPool;
use tokio::sync::Semaphore;
use crate::config::Config;
use crate::quality::QualityConfig;

/// Max number of OCR jobs that run in parallel (bounded queue).
/// Additional submissions queue in the semaphore automatically.
pub const OCR_CONCURRENCY: usize = 4;

#[derive(Clone)]
pub struct AppState {
    pub db: PgPool,
    pub config: Arc<Config>,
    pub quality_config: QualityConfig,
    /// Bounded semaphore controlling concurrent inline OCR tasks.
    #[allow(dead_code)]
    pub ocr_semaphore: Arc<Semaphore>,
}
