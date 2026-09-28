// rust-sports-attendance-service/src/config.rs
use std::env;

#[derive(Debug, Clone)]
pub struct Config {
    /// Full PostgreSQL connection string built from DBP_* vars or DATABASE_URL
    pub database_url: String,
    /// Full Redis connection string built from REDIS_* vars or REDIS_URL
    pub redis_url: String,
    /// Port this internal service listens on (default 8088)
    pub port: u16,
    /// Shared secret key for X-Internal-Key authentication
    pub internal_api_key: String,
    /// Maximum student rebuilds in flight simultaneously (production baseline: 1)
    pub max_concurrent_students: usize,
    /// Maximum PostgreSQL connection pool size (default 6)
    pub db_pool_max: u32,
    /// Interval in seconds between scheduled attendance runs (default 120)
    pub schedule_interval_secs: u64,
    /// Redis distributed lock TTL in seconds (default 180)
    pub lock_ttl_secs: usize,
}

impl Config {
    pub fn from_env() -> anyhow::Result<Self> {
        dotenv::dotenv().ok();

        // ── PostgreSQL ───────────────────────────────────────────────────────────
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
                let url = format!("postgres://{}:{}@{}:{}/{}", user, pass, host, port, name);
                tracing::info!("DB: using DBP_* vars -> host={} db={}", host, name);
                url
            }
        };

        // ── Redis ────────────────────────────────────────────────────────────────
        let redis_url = match env::var("REDIS_URL") {
            Ok(url) if !url.is_empty() => url,
            _ => {
                let host = env::var("REDIS_HOST").unwrap_or_else(|_| "127.0.0.1".into());
                let port = env::var("REDIS_PORT").unwrap_or_else(|_| "6379".into());
                match env::var("REDIS_PASSWORD").ok().filter(|p| !p.is_empty()) {
                    Some(pass) => format!("redis://:{}@{}:{}", pass, host, port),
                    None => format!("redis://{}:{}", host, port),
                }
            }
        };

        Ok(Config {
            database_url,
            redis_url,
            port: env::var("RUST_SPORTS_PORT")
                .unwrap_or_else(|_| "8088".into())
                .parse()
                .unwrap_or(8088),
            internal_api_key: env::var("RUST_INTERNAL_KEY")
                .unwrap_or_else(|_| "sports-attendance-internal-secret".into()),
            max_concurrent_students: env::var("MAX_CONCURRENT_STUDENTS")
                .unwrap_or_else(|_| "1".into())
                .parse()
                .unwrap_or(1),
            db_pool_max: env::var("DB_POOL_MAX")
                .unwrap_or_else(|_| "6".into())
                .parse()
                .unwrap_or(6),
            schedule_interval_secs: env::var("SCHEDULE_INTERVAL_SECS")
                .unwrap_or_else(|_| "120".into())
                .parse()
                .unwrap_or(120),
            lock_ttl_secs: env::var("LOCK_TTL_SECS")
                .unwrap_or_else(|_| "180".into())
                .parse()
                .unwrap_or(180),
        })
    }
}
