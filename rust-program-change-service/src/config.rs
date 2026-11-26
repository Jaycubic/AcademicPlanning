use std::{env, str::FromStr, sync::Arc};

#[derive(Debug, Clone)]
pub struct Config {
    pub bind_addr: String,
    pub port: u16,
    pub postgres_url: String,
    pub internal_key: Arc<[u8]>,
    pub staff_assertion_key: Arc<[u8]>,
    pub session_idle_secs: i64,
    pub db_pool_max: u32,
    pub http_workers: usize,
    pub request_timeout_secs: u64,
    pub max_request_bytes: usize,
    pub rust_log: String,
}

impl Config {
    pub fn from_env() -> anyhow::Result<Self> {
        let postgres_url = match env::var("PROGRAM_CHANGE_DATABASE_URL") {
            Ok(url) if !url.trim().is_empty() => url.trim().to_string(),
            _ => anyhow::bail!("PROGRAM_CHANGE_DATABASE_URL is required"),
        };

        let internal_key_str = match env::var("PROGRAM_CHANGE_INTERNAL_KEY") {
            Ok(k) if !k.trim().is_empty() => k.trim().to_string(),
            _ => anyhow::bail!("PROGRAM_CHANGE_INTERNAL_KEY is required"),
        };
        if internal_key_str.as_bytes().len() < 32 {
            anyhow::bail!("PROGRAM_CHANGE_INTERNAL_KEY must be at least 32 bytes");
        }
        let internal_key: Arc<[u8]> = internal_key_str.into_bytes().into();

        let staff_assertion_key_str = match env::var("PROGRAM_CHANGE_STAFF_ASSERTION_KEY") {
            Ok(k) if !k.trim().is_empty() => k.trim().to_string(),
            _ => anyhow::bail!("PROGRAM_CHANGE_STAFF_ASSERTION_KEY is required"),
        };
        if staff_assertion_key_str.as_bytes().len() < 32 {
            anyhow::bail!("PROGRAM_CHANGE_STAFF_ASSERTION_KEY must be at least 32 bytes");
        }
        let staff_assertion_key: Arc<[u8]> = staff_assertion_key_str.into_bytes().into();

        if internal_key == staff_assertion_key {
            anyhow::bail!(
                "PROGRAM_CHANGE_INTERNAL_KEY and PROGRAM_CHANGE_STAFF_ASSERTION_KEY must not be equal"
            );
        }

        let bind_addr = env::var("PROGRAM_CHANGE_BIND_ADDR").unwrap_or_else(|_| "127.0.0.1".into());
        let port = parse_or("PROGRAM_CHANGE_PORT", 8052u16)?;
        let session_idle_secs = parse_or("PROGRAM_CHANGE_SESSION_IDLE_SECS", 1800i64)?;
        let db_pool_max = parse_or("PROGRAM_CHANGE_DB_POOL_MAX", 10u32)?;
        let http_workers = parse_or("PROGRAM_CHANGE_HTTP_WORKERS", 2usize)?;
        let request_timeout_secs = parse_or("PROGRAM_CHANGE_REQUEST_TIMEOUT_SECS", 15u64)?;
        let max_request_bytes = parse_or("PROGRAM_CHANGE_MAX_REQUEST_BYTES", 65536usize)?;
        let rust_log = env::var("RUST_LOG")
            .unwrap_or_else(|_| "rust_program_change_service=info,actix_web=info".into());

        Ok(Config {
            bind_addr,
            port,
            postgres_url,
            internal_key,
            staff_assertion_key,
            session_idle_secs,
            db_pool_max,
            http_workers,
            request_timeout_secs,
            max_request_bytes,
            rust_log,
        })
    }
}

fn parse_or<T: FromStr>(name: &str, default: T) -> anyhow::Result<T>
where
    T::Err: std::fmt::Display,
{
    match env::var(name) {
        Ok(value) if !value.trim().is_empty() => value
            .trim()
            .parse()
            .map_err(|error| anyhow::anyhow!("Invalid {name}: {error}")),
        _ => Ok(default),
    }
}
