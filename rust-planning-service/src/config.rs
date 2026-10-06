// rust-planning-service/src/config.rs
// Loads environment configuration for the Rust Planning Microservice.

use std::env;

#[derive(Debug, Clone)]
pub struct Config {
    /// Full PostgreSQL connection string
    pub database_url: String,
    /// Internal port (default 8078)
    pub port: u16,
    /// Shared secret authenticating Node.js -> Rust calls (x-internal-key header)
    pub internal_api_key: String,
    /// Maximum DB pool connections (default 10)
    pub db_pool_max: u32,
    /// Logging filter directive
    pub rust_log: String,
}

impl Config {
    pub fn from_env() -> anyhow::Result<Self> {
        dotenv::dotenv().ok();

        // ── PostgreSQL ────────────────────────────────────────────────────────
        let database_url = match env::var("DATABASE_URL") {
            Ok(url) if url.starts_with("postgres") => {
                tracing::info!("DB: using DATABASE_URL");
                url
            }
            _ => {
                let name = env::var("DBP_NAME").unwrap_or_else(|_| "academicplanning".into());
                let user = env::var("DBP_USER").unwrap_or_else(|_| "jofrey".into());
                let pass = env::var("DBP_PASSWORD").unwrap_or_else(|_| "2025".into());
                let host = env::var("DBP_HOST").unwrap_or_else(|_| "127.0.0.1".into());
                let port = env::var("DBP_PORT").unwrap_or_else(|_| "5432".into());
                let url = format!("postgres://{}:{}@{}:{}/{}", user, pass, host, port, name);
                tracing::info!("DB: using DBP_* vars -> host={} db={}", host, name);
                url
            }
        };

        if database_url.is_empty() {
            anyhow::bail!("DATABASE_URL or DBP_* connection parameters are required");
        }

        let port: u16 = env::var("PORT")
            .or_else(|_| env::var("RUST_PLANNING_PORT"))
            .unwrap_or_else(|_| "8078".into())
            .parse()
            .unwrap_or(8078);

        let internal_api_key = env::var("INTERNAL_API_KEY")
            .or_else(|_| env::var("RUST_PLANNING_INTERNAL_KEY"))
            .or_else(|_| env::var("RUST_INTERNAL_KEY"))
            .unwrap_or_default();

        if internal_api_key.trim().is_empty() {
            anyhow::bail!("INTERNAL_API_KEY or RUST_PLANNING_INTERNAL_KEY is required");
        }

        let db_pool_max: u32 = env::var("DB_POOL_MAX")
            .unwrap_or_else(|_| "10".into())
            .parse()
            .unwrap_or(10);

        let rust_log = env::var("RUST_LOG")
            .unwrap_or_else(|_| "rust_planning_service=info,actix_web=warn".into());

        Ok(Config {
            database_url,
            port,
            internal_api_key,
            db_pool_max,
            rust_log,
        })
    }
}
