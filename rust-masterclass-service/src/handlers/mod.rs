// rust-masterclass-service/src/handlers/mod.rs

pub mod status;
pub mod lookup;
pub mod qr;
pub mod register;

use std::sync::Arc;
use sqlx::PgPool;
use crate::config::Config;

#[derive(Clone)]
pub struct AppState {
    pub db: PgPool,
    pub config: Arc<Config>,
}
