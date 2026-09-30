// rust-masterclass-service/src/config.rs
// Loads all environment variables once at startup.
// Connects to PostgreSQL (academicplanning, app schema).

use std::env;

#[derive(Debug, Clone)]
#[allow(dead_code)]
pub struct Config {
    /// Full PostgreSQL connection string
    pub database_url: String,
    /// Port this microservice listens on (default 8087, internal only)
    pub port: u16,
    /// Secret key Node.js sends as X-Internal-Key to authenticate every call
    pub internal_api_key: String,
    /// Separate JWT secret for portal tokens
    #[allow(dead_code)]
    pub portal_jwt_secret: String,
    /// Maximum DB pool connections (default 20)
    pub db_pool_max: u32,
    /// Directory where uploaded screenshots are staged before registration
    pub screenshot_staging_dir: String,
    /// Permanent directory where screenshots are moved on successful registration
    pub screenshot_permanent_dir: String,
    /// Minimum width in pixels for screenshot quality gate
    pub quality_min_width: u32,
    /// Minimum height in pixels for screenshot quality gate
    pub quality_min_height: u32,
    /// Minimum file size in bytes for screenshot quality gate
    pub quality_min_file_size_bytes: usize,
    /// Maximum file size in bytes for screenshot quality gate
    pub quality_max_file_size_bytes: usize,
    /// Minimum brightness score (0-255)
    pub quality_min_brightness: f64,
    /// Maximum brightness score (0-255)
    pub quality_max_brightness: f64,
    /// Minimum contrast score
    pub quality_min_contrast: f64,
    /// Minimum sharpness score (Laplacian variance)
    pub quality_min_sharpness: f64,

    /// Maximum age of payment transaction in hours before rejection (default 12, env MAX_PAYMENT_AGE_HOURS)
    pub max_payment_age_hours: i64,

    // ── OCR worker (Phase 4) ─────────────────────────────────────────────────
    /// Maximum OCR attempts before a row is permanently marked FAILED
    pub ocr_max_attempts: i32,
    /// Seconds between OCR poll cycles
    pub ocr_poll_interval_secs: u64,

    // ── Drive worker (Phase 5) ───────────────────────────────────────────────
    /// Google OAuth2 client ID (same as Node app — same Google Cloud project)
    pub google_client_id: String,
    /// Google OAuth2 client secret
    pub google_client_secret: String,
    /// Email whose refresh_token row in app.users is used for Drive uploads
    pub google_drive_service_email: String,
    /// Target Drive folder ID (SportsMasterClassPaymentScreenShot)
    pub google_drive_folder_id: String,
    /// Max concurrent Drive uploads (semaphore permit count)
    pub drive_upload_concurrency: usize,
    /// Seconds between Drive poll cycles
    pub drive_poll_interval_secs: u64,
    /// Maximum Drive upload attempts before a row is permanently marked FAILED
    pub drive_max_attempts: i32,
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
                tracing::info!("DB: using DBP_* vars → host={} db={}", host, name);
                url
            }
        };

        let port: u16 = env::var("RUST_MASTERCLASS_PORT")
            .unwrap_or_else(|_| "8087".into())
            .parse()
            .unwrap_or(8087);

        let internal_api_key = env::var("RUST_MASTERCLASS_INTERNAL_KEY")
            .or_else(|_| env::var("RUST_INTERNAL_KEY"))
            .unwrap_or_else(|_| "8f3a1d9e2b7c4f0a5e8d1b4c7f2e9a3d6b0c5e8f1a4d7b2c9e0f3a6d1b4e7c2a".into());

        let portal_jwt_secret = env::var("MASTERCLASS_PORTAL_JWT_SECRET")
            .unwrap_or_else(|_| "masterclass_portal_jwt_secret_flame_2026".into());

        let db_pool_max: u32 = env::var("DB_POOL_MAX")
            .unwrap_or_else(|_| "20".into())
            .parse()
            .unwrap_or(20);

        let screenshot_staging_dir = env::var("SCREENSHOT_STAGING_DIR")
            .unwrap_or_else(|_| "./uploads/masterclass/staging".into());

        let screenshot_permanent_dir = env::var("SCREENSHOT_PERMANENT_DIR")
            .unwrap_or_else(|_| "./uploads/masterclass/permanent".into());

        let quality_min_width: u32 = env::var("QUALITY_MIN_WIDTH")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(480);

        let quality_min_height: u32 = env::var("QUALITY_MIN_HEIGHT")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(800);

        let quality_min_file_size_kb: usize = env::var("QUALITY_MIN_FILE_SIZE_KB")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(15);
        let quality_min_file_size_bytes = quality_min_file_size_kb * 1024;

        let quality_max_file_size_mb: usize = env::var("QUALITY_MAX_FILE_SIZE_MB")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(8);
        let quality_max_file_size_bytes = quality_max_file_size_mb * 1024 * 1024;

        let quality_min_brightness: f64 = env::var("QUALITY_MIN_BRIGHTNESS")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(15.0);

        let quality_max_brightness: f64 = env::var("QUALITY_MAX_BRIGHTNESS")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(240.0);

        let quality_min_contrast: f64 = env::var("QUALITY_MIN_CONTRAST")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(15.0);

        let quality_min_sharpness: f64 = env::var("QUALITY_MIN_SHARPNESS")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(80.0);

        // ── OCR worker ────────────────────────────────────────────────────────
        let ocr_max_attempts: i32 = env::var("OCR_MAX_ATTEMPTS")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(3);

        let ocr_poll_interval_secs: u64 = env::var("OCR_POLL_INTERVAL_SECS")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(3);

        // ── Drive worker ──────────────────────────────────────────────────────
        let google_client_id = env::var("GOOGLE_CLIENT_ID")
            .unwrap_or_default();

        let google_client_secret = env::var("GOOGLE_CLIENT_SECRET")
            .unwrap_or_default();

        let google_drive_service_email = env::var("GOOGLE_DRIVE_SERVICE_EMAIL")
            .unwrap_or_else(|_| "sandeep.yadav@flame.edu.in".into());

        let google_drive_folder_id = env::var("GOOGLE_DRIVE_FOLDER_ID")
            .unwrap_or_else(|_| "19Ol4Z4ebyUF-V9Y9WpMG-2XWVjcucmXe".into());

        let drive_upload_concurrency: usize = env::var("DRIVE_UPLOAD_CONCURRENCY")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(3);

        let drive_poll_interval_secs: u64 = env::var("DRIVE_POLL_INTERVAL_SECS")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(5);

        let drive_max_attempts: i32 = env::var("DRIVE_MAX_ATTEMPTS")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(5);

        let max_payment_age_hours: i64 = env::var("MAX_PAYMENT_AGE_HOURS")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(12);

        Ok(Config {
            database_url,
            port,
            internal_api_key,
            portal_jwt_secret,
            db_pool_max,
            screenshot_staging_dir,
            screenshot_permanent_dir,
            quality_min_width,
            quality_min_height,
            quality_min_file_size_bytes,
            quality_max_file_size_bytes,
            quality_min_brightness,
            quality_max_brightness,
            quality_min_contrast,
            quality_min_sharpness,
            max_payment_age_hours,
            // OCR worker
            ocr_max_attempts,
            ocr_poll_interval_secs,
            // Drive worker
            google_client_id,
            google_client_secret,
            google_drive_service_email,
            google_drive_folder_id,
            drive_upload_concurrency,
            drive_poll_interval_secs,
            drive_max_attempts,
        })
    }
}
