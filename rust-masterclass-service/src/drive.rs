// rust-masterclass-service/src/drive.rs
// Phase 5 — Google Drive upload worker module.
// Reads the OAuth2 refresh token from app.users (same table/query as
// importAnnexureController.js), exchanges it for an access token (with
// in-memory caching to avoid per-upload round trips), and uploads files to the
// SportsMasterClassPaymentScreenShot Drive folder via the Drive v3 multipart API.

use crate::config::Config;
use reqwest::multipart;
use serde::Deserialize;
use sqlx::PgPool;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::RwLock;

// ── Error type ─────────────────────────────────────────────────────────────────

#[derive(Debug)]
pub enum DriveError {
    /// No refresh_token row found for the configured service email.
    NoRefreshToken,
    /// The refresh token was rejected by Google (revoked or expired) — retrying won't help.
    RefreshTokenInvalid(String),
    /// Any other network / HTTP / JSON error.
    Other(String),
}

impl std::fmt::Display for DriveError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            DriveError::NoRefreshToken => write!(f, "No refresh_token found for service email in app.users"),
            DriveError::RefreshTokenInvalid(msg) => write!(f, "Refresh token invalid (re-authorization needed): {}", msg),
            DriveError::Other(msg) => write!(f, "{}", msg),
        }
    }
}

impl From<sqlx::Error> for DriveError {
    fn from(e: sqlx::Error) -> Self { DriveError::Other(format!("DB error: {}", e)) }
}
impl From<reqwest::Error> for DriveError {
    fn from(e: reqwest::Error) -> Self { DriveError::Other(format!("HTTP error: {}", e)) }
}
impl From<std::io::Error> for DriveError {
    fn from(e: std::io::Error) -> Self { DriveError::Other(format!("IO error: {}", e)) }
}

// ── Token cache ────────────────────────────────────────────────────────────────

/// Shared, process-wide cache for the Google access token.
/// Constructed once at worker startup and passed into the drive loop.
pub struct TokenCache {
    /// Inner state: (token, expires_at). None if never fetched.
    pub access_token: RwLock<Option<(String, Instant)>>,
}

impl TokenCache {
    pub fn new() -> Arc<Self> {
        Arc::new(TokenCache {
            access_token: RwLock::new(None),
        })
    }
}

// ── Access token (with caching) ────────────────────────────────────────────────

/// Returns a valid access token, refreshing only when needed (60-second safety margin).
pub async fn get_access_token(
    cfg: &Config,
    pool: &PgPool,
    cache: &TokenCache,
) -> Result<String, DriveError> {
    // Fast path: check cache under a read lock.
    {
        let guard = cache.access_token.read().await;
        if let Some((token, expires_at)) = guard.as_ref() {
            if Instant::now() < *expires_at - Duration::from_secs(60) {
                return Ok(token.clone());
            }
        }
    }

    // Slow path: refresh token round-trip.
    let refresh_token = get_refresh_token(pool, &cfg.google_drive_service_email).await?;

    let client = reqwest::Client::new();
    let resp = client
        .post("https://oauth2.googleapis.com/token")
        .form(&[
            ("grant_type", "refresh_token"),
            ("client_id", cfg.google_client_id.as_str()),
            ("client_secret", cfg.google_client_secret.as_str()),
            ("refresh_token", refresh_token.as_str()),
        ])
        .send()
        .await?;

    if resp.status() == reqwest::StatusCode::UNAUTHORIZED
        || resp.status() == reqwest::StatusCode::BAD_REQUEST
    {
        let body = resp.text().await.unwrap_or_default();
        return Err(DriveError::RefreshTokenInvalid(body));
    }

    #[derive(Deserialize)]
    struct TokenResponse {
        access_token: String,
        expires_in: u64,
    }
    let parsed: TokenResponse = resp.error_for_status()?.json().await?;

    let expires_at = Instant::now() + Duration::from_secs(parsed.expires_in);
    tracing::info!(
        expires_in = parsed.expires_in,
        "Google access token refreshed (cached until ~{}s from now)",
        parsed.expires_in
    );
    *cache.access_token.write().await = Some((parsed.access_token.clone(), expires_at));
    Ok(parsed.access_token)
}

/// Reads the refresh token for `service_email` from `app.users`.
/// This is a byte-for-byte port of findUserRowWithRefreshToken()'s SQL from
/// importAnnexureController.js — same table, same schema, same ORDER BY id DESC LIMIT 1.
async fn get_refresh_token(pool: &PgPool, service_email: &str) -> Result<String, DriveError> {
    let row: Option<(String,)> = sqlx::query_as(
        r#"
        SELECT refresh_token FROM app.users
        WHERE email = $1 AND refresh_token IS NOT NULL
        ORDER BY id DESC LIMIT 1
        "#,
    )
    .bind(service_email)
    .fetch_optional(pool)
    .await?;

    row.map(|(t,)| t).ok_or(DriveError::NoRefreshToken)
}

// ── Filename construction ──────────────────────────────────────────────────────

/// Build the Drive filename from student number, name, and extension.
/// e.g. build_drive_filename("2023001234", "Jane O'Doe", "jpg") → "2023001234-Jane_ODoe.jpg"
pub fn build_drive_filename(stu_num: &str, student_name: &str, ext: &str) -> String {
    let sanitized: String = student_name
        .chars()
        .map(|c| if c.is_alphanumeric() || c == ' ' { c } else { '_' })
        .collect::<String>()
        .trim()
        .replace(' ', "_");
    format!("{}-{}.{}", stu_num.trim(), sanitized, ext)
}

// ── Drive v3 multipart upload ──────────────────────────────────────────────────

/// Upload `file_path` to Google Drive, returning `(file_id, web_view_link)`.
pub async fn upload_to_drive(
    cfg: &Config,
    access_token: &str,
    file_path: &Path,
    drive_filename: &str,
) -> Result<(String, String), DriveError> {
    let file_bytes = tokio::fs::read(file_path).await?;
    let mime = mime_guess::from_path(file_path)
        .first_or_octet_stream()
        .to_string();

    let metadata = serde_json::json!({
        "name": drive_filename,
        "parents": [cfg.google_drive_folder_id],
    });

    let form = multipart::Form::new()
        .part(
            "metadata",
            multipart::Part::text(metadata.to_string())
                .mime_str("application/json; charset=UTF-8")
                .map_err(|e| DriveError::Other(format!("MIME error: {}", e)))?,
        )
        .part(
            "file",
            multipart::Part::bytes(file_bytes)
                .mime_str(&mime)
                .map_err(|e| DriveError::Other(format!("MIME error: {}", e)))?
                .file_name(drive_filename.to_string()),
        );

    let client = reqwest::Client::new();
    let resp = client
        .post(
            "https://www.googleapis.com/upload/drive/v3/files\
             ?uploadType=multipart&fields=id,webViewLink",
        )
        .bearer_auth(access_token)
        .multipart(form)
        .send()
        .await?
        .error_for_status()?;

    #[derive(Deserialize)]
    struct DriveFile {
        id: String,
        #[serde(rename = "webViewLink")]
        web_view_link: String,
    }

    let parsed: DriveFile = resp.json().await?;
    Ok((parsed.id, parsed.web_view_link))
}
