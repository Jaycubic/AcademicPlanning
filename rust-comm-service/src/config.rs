// src/config.rs
// Loads all environment variables once at startup.
// Reuses the SAME env var names as Node.js (DBP_*, REDIS_*) so you only
// maintain one .env file on the server.

use std::env;

#[derive(Debug, Clone)]
pub struct Config {
    /// Full PostgreSQL connection string — built from DBP_* vars automatically
    pub database_url: String,
    /// Full Redis connection string — built from REDIS_* vars automatically
    pub redis_url: String,
    /// Port this service listens on (default 8085, internal only)
    pub port: u16,
    /// Secret key Node.js sends as X-Internal-Key to authenticate every call
    pub internal_api_key: String,
    /// Maximum DB pool connections (default 20)
    pub db_pool_max: u32,
    /// Redis key TTL in seconds (default 3600 = 1 hour)
    pub cache_ttl_secs: u64,
}

impl Config {
    pub fn from_env() -> anyhow::Result<Self> {
        dotenv::dotenv().ok();

        // Use DATABASE_URL only if it's a valid postgres connection string.
        // The .env may contain DATABASE_URL for other services (e.g. HTTP URLs);
        // in that case fall through to the DBP_* vars used by Node.js connection.js
        let database_url = match env::var("DATABASE_URL") {
            Ok(url) if url.starts_with("postgres") => {
                tracing::info!("DB: using DATABASE_URL");
                url
            }
            _ => {
                let name = env::var("DBP_NAME").unwrap_or_else(|_| "academicplanning".into());
                let user = env::var("DBP_USER").unwrap_or_else(|_| "postgres".into());
                let pass = env::var("DBP_PASSWORD").unwrap_or_default();
                let host = env::var("DBP_HOST").unwrap_or_else(|_| "127.0.0.1".into());
                let port = env::var("DBP_PORT").unwrap_or_else(|_| "5432".into());
                let url  = format!("postgres://{}:{}@{}:{}/{}", user, pass, host, port, name);
                tracing::info!("DB: using DBP_* vars → host={} db={}", host, name);
                url
            }
        };

        // ── Redis ──────────────────────────────────────────────────────────────
        // Mirrors server/utils/redisClient.js: REDIS_HOST + REDIS_PORT + optional REDIS_PASSWORD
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

        Ok(Config {
            database_url,
            redis_url,
            port: env::var("RUST_COMM_PORT")
                .unwrap_or_else(|_| "8085".into())
                .parse()
                .unwrap_or(8085),
            internal_api_key: required("RUST_INTERNAL_KEY")?,
            db_pool_max: env::var("DB_POOL_MAX")
                .unwrap_or_else(|_| "20".into())
                .parse()
                .unwrap_or(20),
            cache_ttl_secs: env::var("CACHE_TTL_SECS")
                .unwrap_or_else(|_| "3600".into())
                .parse()
                .unwrap_or(3600),
        })
    }
}

fn required(key: &str) -> anyhow::Result<String> {
    env::var(key).map_err(|_| anyhow::anyhow!("Missing required env var: {}", key))
}
