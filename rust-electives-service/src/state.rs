use sqlx::{MySqlPool, PgPool};
use std::sync::Arc;

use crate::config::Config;

#[derive(Clone)]
pub struct AppState {
    pub postgres: PgPool,
    pub mysql: MySqlPool,
    pub config: Arc<Config>,
}
