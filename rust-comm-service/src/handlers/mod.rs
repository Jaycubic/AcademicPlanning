// src/handlers/mod.rs
pub mod email_config;
pub mod message_type;
pub mod send_email;
pub mod history;

/// Shared application state injected via actix-web Data.
#[derive(Clone)]
pub struct AppState {
    pub db:     sqlx::PgPool,
    pub redis:  deadpool_redis::Pool,
    pub config: std::sync::Arc<crate::config::Config>,
}
