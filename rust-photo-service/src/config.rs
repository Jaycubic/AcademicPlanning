// src/config.rs
// Loads all environment variables once at startup.
// Connects to MySQL (studentdata) — NOT PostgreSQL like rust-comm-service.

use std::env;

#[derive(Debug, Clone)]
pub struct Config {
    /// Full MySQL connection string — built from DB_* vars
    pub database_url: String,
    /// Full Redis connection string — built from REDIS_* vars
    #[allow(dead_code)]
    pub redis_url: String,
    /// Port this service listens on (default 8086, internal only)
    pub port: u16,
    /// Secret key Node.js sends as X-Internal-Key to authenticate every call
    pub internal_api_key: String,
    /// Separate JWT secret for photo portal tokens (NEVER the admin JWT_SECRET)
    pub photo_jwt_secret: String,
    /// Directory where student photos are stored on disk
    pub photo_dir: String,
    /// Maximum DB pool connections (default 50 for high concurrency)
    pub db_pool_max: u32,
    /// Redis key TTL in seconds (default 3600 = 1 hour)
    #[allow(dead_code)]
    pub cache_ttl_secs: u64,
    /// Maximum photo upload size in bytes (default 5MB)
    pub max_photo_bytes: usize,
}

impl Config {
    pub fn from_env() -> anyhow::Result<Self> {
        dotenv::dotenv().ok();

        // ── MySQL ─────────────────────────────────────────────────────────────
        let database_url = match env::var("DATABASE_URL") {
            Ok(url) if url.starts_with("mysql") => {
                tracing::info!("DB: using DATABASE_URL");
                url
            }
            _ => {
                let name = env::var("DB_NAME").unwrap_or_else(|_| "studenttracking".into());
                let user = env::var("DB_USER").unwrap_or_else(|_| "root".into());
                let pass = env::var("DB_PASSWORD").unwrap_or_default();
                let host = env::var("DB_HOST").unwrap_or_else(|_| "127.0.0.1".into());
                let port = env::var("DB_PORT").unwrap_or_else(|_| "3306".into());
                let url  = format!("mysql://{}:{}@{}:{}/{}", user, pass, host, port, name);
                tracing::info!("DB: using DB_* vars → host={} db={}", host, name);
                url
            }
        };

        // ── Redis ─────────────────────────────────────────────────────────────
        let redis_url = match env::var("REDIS_URL") {
            Ok(url) if !url.is_empty() => url,
            _ => {
                let host = env::var("REDIS_HOST").unwrap_or_else(|_| "127.0.0.1".into());
                let port = env::var("REDIS_PORT").unwrap_or_else(|_| "6379".into());
                match env::var("REDIS_PASSWORD").ok().filter(|p| !p.is_empty()) {
                    Some(pass) => format!("redis://:{}@{}:{}", pass, host, port),
                    None       => format!("redis://{}:{}", host, port),
                }
            }
        };

        let max_mb: usize = env::var("MAX_PHOTO_SIZE_MB")
            .unwrap_or_else(|_| "30".into())
            .parse()
            .unwrap_or(30);

        Ok(Config {
            database_url,
            redis_url,
            port: env::var("RUST_PHOTO_PORT")
                .unwrap_or_else(|_| "8086".into())
                .parse()
                .unwrap_or(8086),
            internal_api_key: required("RUST_INTERNAL_KEY")?,
            photo_jwt_secret: required("PHOTO_JWT_SECRET")?,
            photo_dir: env::var("PHOTO_DIR")
                .unwrap_or_else(|_| "/opt/View/StudentTrackingSystem/server/Photos".into()),
            db_pool_max: env::var("DB_POOL_MAX")
                .unwrap_or_else(|_| "50".into())
                .parse()
                .unwrap_or(50),
            cache_ttl_secs: env::var("CACHE_TTL_SECS")
                .unwrap_or_else(|_| "3600".into())
                .parse()
                .unwrap_or(3600),
            max_photo_bytes: max_mb * 1024 * 1024,
        })
    }
}

fn required(key: &str) -> anyhow::Result<String> {
    env::var(key).map_err(|_| anyhow::anyhow!("Missing required env var: {}", key))
}
