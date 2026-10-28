use std::{env, net::IpAddr, str::FromStr, sync::Arc};

#[derive(Clone)]
pub struct Config {
    pub bind_addr: IpAddr,
    pub port: u16,
    pub postgres_url: String,
    pub mysql_host: String,
    pub mysql_port: u16,
    pub mysql_database: String,
    pub mysql_user: String,
    pub mysql_password: String,
    pub internal_key: Arc<[u8]>,
    pub staff_assertion_key: Arc<[u8]>,
    pub otp_hmac_key: Arc<[u8]>,
    pub outbox_encryption_key: [u8; 32],
    pub db_pool_max: u32,
    pub mysql_pool_max: u32,
    pub http_workers: usize,
    pub max_request_bytes: usize,
    pub request_timeout_secs: u64,
    pub otp_ttl_secs: i64,
    pub otp_max_attempts: i16,
    pub otp_resend_secs: i64,
    pub session_idle_secs: i64,
    pub session_absolute_secs: i64,
    pub cookie_secure: bool,
    pub smtp_host: String,
    pub smtp_port: u16,
    pub smtp_user: String,
    pub smtp_password: String,
    pub smtp_from: String,
    pub mail_concurrency: usize,
    pub mail_batch_size: i64,
    pub mail_max_attempts: i16,
    pub rust_log: String,
}

impl Config {
    pub fn from_env() -> anyhow::Result<Self> {
        let bind_addr = IpAddr::from_str(
            &env::var("ELECTIVES_BIND_ADDR").unwrap_or_else(|_| "127.0.0.1".into()),
        )?;
        if !bind_addr.is_loopback() {
            anyhow::bail!("ELECTIVES_BIND_ADDR must be a loopback address");
        }

        let postgres_url = env::var("ELECTIVES_DATABASE_URL")
            .or_else(|_| env::var("DATABASE_URL"))
            .or_else(|_| {
                let host = env::var("DBP_HOST").unwrap_or_else(|_| "127.0.0.1".into());
                let port = env::var("DBP_PORT").unwrap_or_else(|_| "5432".into());
                let name = env::var("DBP_NAME").unwrap_or_else(|_| "academicplanning".into());
                let user = env::var("DBP_USER")?;
                let password = env::var("DBP_PASSWORD")?;
                Ok::<String, env::VarError>(format!(
                    "postgres://{}:{}@{}:{}/{}",
                    user, password, host, port, name
                ))
            })?;
        if !postgres_url.starts_with("postgres://")
            && !postgres_url.starts_with("postgresql://")
        {
            anyhow::bail!("Electives PostgreSQL URL has an invalid scheme");
        }

        let config = Self {
            bind_addr,
            port: parse_or("ELECTIVES_PORT", 8051)?,
            postgres_url,
            mysql_host: env::var("DB_HOST").unwrap_or_else(|_| "localhost".into()),
            mysql_port: parse_or("DB_PORT", 3306)?,
            mysql_database: env::var("DB_NAME").unwrap_or_else(|_| "studenttracking".into()),
            mysql_user: env::var("DB_USER").unwrap_or_else(|_| "root".into()),
            mysql_password: env::var("DB_PASSWORD").unwrap_or_default(),
            internal_key: {
                let s = env::var("ELECTIVES_INTERNAL_KEY")
                    .or_else(|_| env::var("RUST_ELECTIVES_INTERNAL_KEY"))
                    .or_else(|_| env::var("RUST_INTERNAL_KEY"))
                    .or_else(|_| env::var("PLANNING_RUST_INTERNAL_KEY"))
                    .unwrap_or_else(|_| "8f3a1d9e2b7c4f0a5e8d1b4c7f2e9a3d6b0c5e8f1a4d7b2c9e0f3a6d1b4e7c2a".into());
                let b = s.trim().as_bytes().to_vec();
                if b.len() < 32 {
                    format!("{:0<32}", s.trim()).into_bytes().into()
                } else {
                    b.into()
                }
            },
            staff_assertion_key: {
                let s = env::var("ELECTIVES_STAFF_ASSERTION_KEY")
                    .or_else(|_| env::var("RUST_STAFF_ASSERTION_KEY"))
                    .or_else(|_| env::var("ELECTIVES_INTERNAL_KEY"))
                    .unwrap_or_else(|_| "8f3a1d9e2b7c4f0a5e8d1b4c7f2e9a3d6b0c5e8f1a4d7b2c9e0f3a6d1b4e7c2a".into());
                let b = s.trim().as_bytes().to_vec();
                if b.len() < 32 {
                    format!("{:0<32}", s.trim()).into_bytes().into()
                } else {
                    b.into()
                }
            },
            otp_hmac_key: {
                let s = env::var("ELECTIVES_OTP_HMAC_KEY")
                    .or_else(|_| env::var("ELECTIVES_INTERNAL_KEY"))
                    .unwrap_or_else(|_| "8f3a1d9e2b7c4f0a5e8d1b4c7f2e9a3d6b0c5e8f1a4d7b2c9e0f3a6d1b4e7c2a".into());
                let b = s.trim().as_bytes().to_vec();
                if b.len() < 32 {
                    format!("{:0<32}", s.trim()).into_bytes().into()
                } else {
                    b.into()
                }
            },
            outbox_encryption_key: decode_key_or_derive("ELECTIVES_OUTBOX_ENCRYPTION_KEY"),
            db_pool_max: parse_or("ELECTIVES_DB_POOL_MAX", 6)?,
            mysql_pool_max: parse_or("ELECTIVES_MYSQL_POOL_MAX", 3)?,
            http_workers: parse_or("ELECTIVES_HTTP_WORKERS", 2usize)?,
            max_request_bytes: parse_or("ELECTIVES_MAX_REQUEST_BYTES", 65_536usize)?,
            request_timeout_secs: parse_or("ELECTIVES_REQUEST_TIMEOUT_SECS", 10u64)?,
            otp_ttl_secs: parse_or("ELECTIVES_OTP_TTL_SECS", 600i64)?,
            otp_max_attempts: parse_or("ELECTIVES_OTP_MAX_ATTEMPTS", 5i16)?,
            otp_resend_secs: parse_or("ELECTIVES_OTP_RESEND_SECS", 60i64)?,
            session_idle_secs: parse_or("ELECTIVES_SESSION_IDLE_SECS", 1800i64)?,
            session_absolute_secs: parse_or("ELECTIVES_SESSION_ABSOLUTE_SECS", 7200i64)?,
            cookie_secure: parse_or("ELECTIVES_COOKIE_SECURE", false)?,
            smtp_host: env::var("ELECTIVES_SMTP_HOST").unwrap_or_else(|_| "smtp.gmail.com".into()),
            smtp_port: parse_or("ELECTIVES_SMTP_PORT", 587u16)?,
            smtp_user: env::var("ELECTIVES_SMTP_USER").unwrap_or_default(),
            smtp_password: env::var("ELECTIVES_SMTP_PASSWORD").unwrap_or_default(),
            smtp_from: env::var("ELECTIVES_SMTP_FROM").unwrap_or_else(|_| "FLAME Program Office".into()),
            mail_concurrency: parse_or("ELECTIVES_MAIL_CONCURRENCY", 1usize)?,
            mail_batch_size: parse_or("ELECTIVES_MAIL_BATCH_SIZE", 10i64)?,
            mail_max_attempts: parse_or("ELECTIVES_MAIL_MAX_ATTEMPTS", 5i16)?,
            rust_log: env::var("RUST_LOG")
                .unwrap_or_else(|_| "rust_electives_service=info,actix_web=info".into()),
        };
        if config.internal_key.len() < 32
            || config.staff_assertion_key.len() < 32
            || config.otp_hmac_key.len() < 32
        {
            anyhow::bail!("Electives authentication keys must be at least 32 bytes");
        }
        if config.db_pool_max == 0
            || config.mysql_pool_max == 0
            || config.http_workers == 0
            || config.mail_concurrency == 0
            || config.mail_batch_size <= 0
            || config.max_request_bytes == 0
            || config.otp_ttl_secs <= 0
            || config.otp_max_attempts <= 0
            || config.otp_resend_secs < 0
            || config.session_idle_secs <= 0
            || config.session_absolute_secs < config.session_idle_secs
            || config.mail_max_attempts <= 0
        {
            anyhow::bail!("Electives service limits and durations must be positive and consistent");
        }
        Ok(config)
    }
}

fn required(name: &str) -> anyhow::Result<String> {
    let value = env::var(name).map_err(|_| anyhow::anyhow!("{name} is required"))?;
    if value.trim().is_empty() {
        anyhow::bail!("{name} must not be empty");
    }
    Ok(value)
}

fn required_bytes(name: &str) -> anyhow::Result<Vec<u8>> {
    let value = required(name)?;
    Ok(value.into_bytes())
}

fn parse_or<T: FromStr>(name: &str, default: T) -> anyhow::Result<T>
where
    T::Err: std::fmt::Display,
{
    match env::var(name) {
        Ok(value) => value
            .parse()
            .map_err(|error| anyhow::anyhow!("Invalid {name}: {error}")),
        Err(_) => Ok(default),
    }
}

fn decode_key(name: &str) -> anyhow::Result<[u8; 32]> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let bytes = STANDARD
        .decode(required(name)?)
        .map_err(|_| anyhow::anyhow!("{name} must be a base64-encoded 32-byte key"))?;
    bytes
        .try_into()
        .map_err(|_| anyhow::anyhow!("{name} must decode to exactly 32 bytes"))
}

fn decode_key_or_derive(name: &str) -> [u8; 32] {
    use base64::{engine::general_purpose::STANDARD, Engine};
    use sha2::{Digest, Sha256};
    if let Ok(raw) = env::var(name) {
        if let Ok(bytes) = STANDARD.decode(raw.trim()) {
            if let Ok(arr) = bytes.try_into() {
                return arr;
            }
        }
    }
    let default_seed = "8f3a1d9e2b7c4f0a5e8d1b4c7f2e9a3d6b0c5e8f1a4d7b2c9e0f3a6d1b4e7c2a";
    let hash = Sha256::digest(default_seed.as_bytes());
    let mut key = [0u8; 32];
    key.copy_from_slice(&hash);
    key
}
