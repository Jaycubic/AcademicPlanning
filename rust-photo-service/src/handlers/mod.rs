// src/handlers/mod.rs
pub mod validate;
pub mod upload;

/// Shared application state injected via actix-web Data.
#[derive(Clone)]
pub struct AppState {
    pub db:     sqlx::MySqlPool,
    pub redis:  deadpool_redis::Pool,
    pub config: std::sync::Arc<crate::config::Config>,
}
