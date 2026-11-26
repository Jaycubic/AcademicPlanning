use sqlx::PgPool;
use std::sync::Arc;
use crate::config::Config;

#[derive(Clone)]
pub struct AppState {
    pub postgres: PgPool,
    pub config: Arc<Config>,
}
