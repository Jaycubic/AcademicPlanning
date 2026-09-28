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

/// Retrieves and sanitizes an environment variable:
/// - Trims leading and trailing whitespace
/// - Handles accidental inline comments (e.g. `VAL # comment` or `# comment`)
/// - Strips enclosing quotes if present (e.g. `"val"` or `'val'`)
/// - Returns `None` if empty
fn clean_env(key: &str) -> Option<String> {
    env::var(key).ok().and_then(|val| {
        let trimmed = val.trim();
        if trimmed.is_empty() {
            return None;
        }

        // If quoted like "..." or '...', preserve inner content and strip quotes
        if (trimmed.starts_with('"') && trimmed.ends_with('"') && trimmed.len() >= 2)
            || (trimmed.starts_with('\'') && trimmed.ends_with('\'') && trimmed.len() >= 2)
        {
            let inner = trimmed[1..trimmed.len() - 1].trim();
            if inner.is_empty() {
                return None;
            }
            return Some(inner.to_string());
        }

        // Strip inline comments starting with '#'
        let without_comment = match trimmed.find('#') {
            Some(idx) => trimmed[..idx].trim(),
            None => trimmed,
        };

        let final_val = without_comment.trim_matches(|c| c == '"' || c == '\'').trim();
        if final_val.is_empty() {
            None
        } else {
            Some(final_val.to_string())
        }
    })
}

fn percent_encode(s: &str) -> String {
    let mut encoded = String::with_capacity(s.len());
    for b in s.bytes() {
        match b {
            b'a'..=b'z' | b'A'..=b'Z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                encoded.push(b as char);
            }
            _ => {
                encoded.push_str(&format!("%{:02X}", b));
            }
        }
    }
    encoded
}

impl Config {
    pub fn from_env() -> anyhow::Result<Self> {
        dotenv::dotenv().ok();

        // ── PostgreSQL ───────────────────────────────────────────────────────────
        let database_url = match clean_env("DATABASE_URL") {
            Some(url) if url.starts_with("postgres") => {
                tracing::info!("DB: using DATABASE_URL");
                url
            }
            _ => {
                let name = clean_env("DBP_NAME").unwrap_or_else(|| "academicplanning".into());
                let user = clean_env("DBP_USER").unwrap_or_else(|| "postgres".into());
                let pass = clean_env("DBP_PASSWORD").unwrap_or_default();
                let host = clean_env("DBP_HOST").unwrap_or_else(|| "127.0.0.1".into());
                let port = clean_env("DBP_PORT").unwrap_or_else(|| "5432".into());
                let encoded_pass = percent_encode(&pass);
                let url = format!("postgres://{}:{}@{}:{}/{}", user, encoded_pass, host, port, name);
                tracing::info!("DB: using DBP_* vars -> host={} db={}", host, name);
                url
            }
        };

        // ── Redis ────────────────────────────────────────────────────────────────
        let redis_url = match clean_env("REDIS_URL") {
            Some(url) => {
                tracing::info!("Redis: using REDIS_URL");
                url
            }
            None => {
                let host = clean_env("REDIS_HOST").unwrap_or_else(|| "127.0.0.1".into());
                let port = clean_env("REDIS_PORT").unwrap_or_else(|| "6379".into());
                let pass = clean_env("REDIS_PASSWORD");
                let has_pass = pass.is_some();
                let url = match pass {
                    Some(p) => format!("redis://:{}@{}:{}", percent_encode(&p), host, port),
                    None => format!("redis://{}:{}", host, port),
                };
                tracing::info!(
                    "Redis: using host={} port={} (authenticated: {})",
                    host,
                    port,
                    has_pass
                );
                url
            }
        };

        Ok(Config {
            database_url,
            redis_url,
            port: clean_env("RUST_SPORTS_PORT")
                .and_then(|v| v.parse().ok())
                .unwrap_or(8088),
            internal_api_key: clean_env("RUST_INTERNAL_KEY")
                .unwrap_or_else(|| "sports-attendance-internal-secret".into()),
            max_concurrent_students: clean_env("MAX_CONCURRENT_STUDENTS")
                .and_then(|v| v.parse().ok())
                .unwrap_or(1),
            db_pool_max: clean_env("DB_POOL_MAX")
                .and_then(|v| v.parse().ok())
                .unwrap_or(6),
            schedule_interval_secs: clean_env("SCHEDULE_INTERVAL_SECS")
                .and_then(|v| v.parse().ok())
                .unwrap_or(120),
            lock_ttl_secs: clean_env("LOCK_TTL_SECS")
                .and_then(|v| v.parse().ok())
                .unwrap_or(180),
        })
    }
}
