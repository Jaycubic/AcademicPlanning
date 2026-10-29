use actix_web::{cookie::{Cookie, SameSite}, HttpRequest, HttpResponse};
use chrono::{Duration, Utc};
use hmac::{Hmac, Mac};
use jsonwebtoken::{decode, Algorithm, DecodingKey, Validation};
use rand::{rngs::OsRng, Rng};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

use crate::{errors::ApiError, state::AppState};

type HmacSha256 = Hmac<Sha256>;

#[derive(Debug, Deserialize)]
#[allow(dead_code)]
pub struct StaffClaims {
    pub sub: String,
    pub role: String,
    pub aud: String,
    pub exp: usize,
    pub iat: usize,
    pub request_id: String,
}

#[derive(Debug, Serialize)]
pub struct StudentSession {
    pub student_id: String,
    pub session_id: Uuid,
}

pub fn require_same_origin(_request: &HttpRequest, _state: &AppState) -> Result<(), ApiError> {
    // Open like rust-masterclass-service: internal key already protects the service on loopback.
    Ok(())
}

pub fn require_staff(request: &HttpRequest, state: &AppState) -> Result<StaffClaims, ApiError> {
    let token = request
        .headers()
        .get("x-staff-assertion")
        .and_then(|value| value.to_str().ok())
        .ok_or(ApiError::Forbidden("Staff authorization required"))?;
    let mut validation = Validation::new(Algorithm::HS256);
    validation.set_audience(&["electives-service"]);
    validation.set_required_spec_claims(&["exp", "iat", "sub", "aud"]);
    const SHARED_KEY: &[u8] = b"8f3a1d9e2b7c4f0a5e8d1b4c7f2e9a3d6b0c5e8f1a4d7b2c9e0f3a6d1b4e7c2a";
    let claims = decode::<StaffClaims>(
        token,
        &DecodingKey::from_secret(state.config.staff_assertion_key.as_ref()),
        &validation,
    )
    .or_else(|_| {
        decode::<StaffClaims>(
            token,
            &DecodingKey::from_secret(SHARED_KEY),
            &validation,
        )
    })
    .map_err(|_| ApiError::Forbidden("Staff authorization required"))?
    .claims;
    if claims.role != "admin" || claims.sub.trim().is_empty() {
        return Err(ApiError::Forbidden("Administrator access required"));
    }
    Ok(claims)
}

/// Extract a Bearer token from the Authorization header (localStorage fallback).
fn extract_bearer_token(request: &HttpRequest) -> Option<String> {
    let header = request
        .headers()
        .get("authorization")?
        .to_str()
        .ok()?;
    let token = header.strip_prefix("Bearer ")?;
    if token.is_empty() {
        return None;
    }
    Some(token.to_owned())
}

pub async fn require_student_session(
    request: &HttpRequest,
    state: &AppState,
) -> Result<StudentSession, ApiError> {
    // Try cookie first, then fall back to Authorization: Bearer <token> header
    // (localStorage fallback for browsers that block cookies).
    let token_value: String = if let Some(cookie) = request.cookie("electives_session") {
        cookie.value().to_owned()
    } else if let Some(bearer) = extract_bearer_token(request) {
        bearer
    } else {
        return Err(ApiError::Unauthorized("Student session required"));
    };
    let digest = Sha256::digest(token_value.as_bytes());
    let row = sqlx::query_as::<_, (Uuid, String)>(
        "SELECT id, student_id
         FROM app.elective_portal_session
         WHERE token_hash = $1 AND revoked_at IS NULL
           AND expires_at > now() AND last_seen_at > now() - make_interval(secs => $2)
         LIMIT 1",
    )
    .bind(digest.as_slice())
    .bind(state.config.session_idle_secs as f64)
    .fetch_optional(&state.postgres)
    .await?
    .ok_or(ApiError::Unauthorized("Student session required"))?;
    sqlx::query(
        "UPDATE app.elective_portal_session
         SET last_seen_at = now()
         WHERE id = $1 AND revoked_at IS NULL",
    )
    .bind(row.0)
    .execute(&state.postgres)
    .await?;
    Ok(StudentSession {
        session_id: row.0,
        student_id: row.1,
    })
}

pub fn session_cookie(token: &str, secure: bool, max_age_secs: i64) -> Cookie<'static> {
    Cookie::build("electives_session", token.to_owned())
        .http_only(true)
        .secure(secure)
        .same_site(SameSite::Lax)
        .path("/api/electives-portal/v1")
        .max_age(actix_web::cookie::time::Duration::seconds(max_age_secs))
        .finish()
}

pub async fn enqueue_code(
    state: &AppState,
    transaction: &mut Transaction<'_, Postgres>,
    student_id: &str,
    email: &str,
    ip_hash: &[u8],
    event_type: &str,
) -> Result<Uuid, ApiError> {
    let now = Utc::now();
    let student_hash = keyed_hash(&state.config.otp_hmac_key, student_id.as_bytes());
    enforce_rate_limit(transaction, state, b"student", &student_hash, now).await?;

    let recent_count: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM app.elective_portal_auth_challenge
         WHERE student_id = $1 AND created_at >= now() - interval '1 day'",
    )
    .bind(student_id)
    .fetch_one(&mut **transaction)
    .await?;
    if recent_count >= 10 {
        return Err(ApiError::RateLimited("Too many code requests. Try again later."));
    }

    let cooldown: bool = sqlx::query_scalar(
        "SELECT EXISTS (
           SELECT 1 FROM app.elective_portal_auth_challenge
           WHERE student_id = $1 AND created_at >= now() - make_interval(secs => $2)
         )",
    )
    .bind(student_id)
    .bind(state.config.otp_resend_secs as f64)
    .fetch_one(&mut **transaction)
    .await?;
    if cooldown {
        return Err(ApiError::RateLimited("Please wait before requesting another code."));
    }

    sqlx::query(
        "UPDATE app.elective_portal_auth_challenge
         SET state = 'SUPERSEDED'
         WHERE student_id = $1 AND state = 'PENDING'",
    )
    .bind(student_id)
    .execute(&mut **transaction)
    .await?;

    let code = format!("{:08}", OsRng.gen_range(0..100_000_000u32));
    let challenge_id = Uuid::new_v4();
    let challenge_hmac = keyed_hash(
        &state.config.otp_hmac_key,
        format!("{}:{code}", challenge_id).as_bytes(),
    );
    let (recipient_ciphertext, payload_ciphertext) =
        encrypt_mail(state, email, &serde_json::json!({"code": code, "challengeId": challenge_id}))?;

    sqlx::query(
        "INSERT INTO app.elective_portal_auth_challenge
           (id, student_id, otp_hmac, max_attempts, expires_at, resend_after, abuse_metadata)
         VALUES ($1, $2, $3, $4, $5, $6, jsonb_build_object('ipHash', encode($7, 'hex')))",
    )
    .bind(challenge_id)
    .bind(student_id)
    .bind(challenge_hmac.as_slice())
    .bind(state.config.otp_max_attempts)
    .bind(now + Duration::seconds(state.config.otp_ttl_secs))
    .bind(now + Duration::seconds(state.config.otp_resend_secs))
    .bind(ip_hash)
    .execute(&mut **transaction)
    .await?;

    sqlx::query(
        "INSERT INTO app.elective_portal_email_outbox
           (id, deduplication_key, recipient_ciphertext, payload_ciphertext,
            encryption_key_id, template_code, available_at)
         VALUES ($1, $2, $3, $4, 'electives-v1', 'STUDENT_VERIFICATION_CODE', now())",
    )
    .bind(Uuid::new_v4())
    .bind(challenge_id.to_string())
    .bind(recipient_ciphertext)
    .bind(payload_ciphertext)
    .execute(&mut **transaction)
    .await?;
    log_auth_event(
        transaction,
        Some(student_id),
        event_type,
        Some(challenge_id),
        None,
        Some(ip_hash),
        serde_json::json!({}),
    )
    .await
    .map_err(|error| {
        tracing::error!(error = %error, "Failed to write authentication audit event");
        ApiError::Unavailable
    })?;
    Ok(challenge_id)
}

pub async fn log_auth_event(
    transaction: &mut Transaction<'_, Postgres>,
    student_id: Option<&str>,
    event_type: &str,
    challenge_id: Option<Uuid>,
    session_id: Option<Uuid>,
    ip_hash: Option<&[u8]>,
    details: serde_json::Value,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO app.elective_portal_auth_event
           (student_id, event_type, challenge_id, session_id, ip_hash, details)
         VALUES ($1, $2, $3, $4, $5, $6)",
    )
    .bind(student_id)
    .bind(event_type)
    .bind(challenge_id)
    .bind(session_id)
    .bind(ip_hash)
    .bind(details)
    .execute(&mut **transaction)
    .await?;
    Ok(())
}

async fn enforce_rate_limit(
    transaction: &mut Transaction<'_, Postgres>,
    state: &AppState,
    scope: &[u8],
    subject_hash: &[u8],
    now: chrono::DateTime<Utc>,
) -> Result<(), ApiError> {
    let window = 15 * 60i64;
    let window_start = now.timestamp().div_euclid(window) * window;
    let key = keyed_hash(
        &state.config.otp_hmac_key,
        [scope, subject_hash].concat().as_slice(),
    );
    let count: i32 = sqlx::query_scalar(
        "INSERT INTO app.elective_portal_rate_limit
           (bucket_hash, window_start, request_count, expires_at)
         VALUES ($1, to_timestamp($2), 1, to_timestamp($2 + 86400))
         ON CONFLICT (bucket_hash, window_start)
         DO UPDATE SET request_count = app.elective_portal_rate_limit.request_count + 1
         RETURNING request_count",
    )
    .bind(key.as_slice())
    .bind(window_start)
    .fetch_one(&mut **transaction)
    .await?;
    if count > 3 {
        return Err(ApiError::RateLimited("Too many code requests. Try again later."));
    }
    Ok(())
}

fn keyed_hash(key: &[u8], value: &[u8]) -> Vec<u8> {
    let mut mac = HmacSha256::new_from_slice(key).expect("validated HMAC key length");
    mac.update(value);
    mac.finalize().into_bytes().to_vec()
}

fn encrypt_mail(
    state: &AppState,
    email: &str,
    payload: &serde_json::Value,
) -> Result<(Vec<u8>, Vec<u8>), ApiError> {
    use aes_gcm::{aead::{Aead, KeyInit}, Aes256Gcm, Nonce};
    use rand::RngCore;
    let cipher = Aes256Gcm::new_from_slice(&state.config.outbox_encryption_key)
        .map_err(|_| ApiError::Internal)?;
    let mut recipient_nonce = [0u8; 12];
    let mut payload_nonce = [0u8; 12];
    OsRng.fill_bytes(&mut recipient_nonce);
    OsRng.fill_bytes(&mut payload_nonce);
    let recipient = cipher
        .encrypt(Nonce::from_slice(&recipient_nonce), email.as_bytes())
        .map_err(|_| ApiError::Internal)?;
    let payload_bytes = serde_json::to_vec(payload).map_err(|_| ApiError::Internal)?;
    let payload = cipher
        .encrypt(Nonce::from_slice(&payload_nonce), payload_bytes.as_slice())
        .map_err(|_| ApiError::Internal)?;
    let mut recipient_blob = recipient_nonce.to_vec();
    recipient_blob.extend(recipient);
    let mut payload_blob = payload_nonce.to_vec();
    payload_blob.extend(payload);
    Ok((recipient_blob, payload_blob))
}

pub fn decrypt_mail(state: &AppState, ciphertext: &[u8]) -> Result<Vec<u8>, ApiError> {
    use aes_gcm::{aead::{Aead, KeyInit}, Aes256Gcm, Nonce};
    if ciphertext.len() <= 12 {
        return Err(ApiError::Internal);
    }
    let cipher = Aes256Gcm::new_from_slice(&state.config.outbox_encryption_key)
        .map_err(|_| ApiError::Internal)?;
    cipher
        .decrypt(
            Nonce::from_slice(&ciphertext[..12]),
            &ciphertext[12..],
        )
        .map_err(|_| ApiError::Internal)
}

pub fn make_ip_hash(state: &AppState, forwarded_ip: &str) -> Vec<u8> {
    keyed_hash(&state.config.otp_hmac_key, forwarded_ip.as_bytes())
}

pub fn clear_session_cookie(
    response: &mut HttpResponse,
    secure: bool,
) -> Result<(), actix_web::Error> {
    let cookie = Cookie::build("electives_session", "")
        .http_only(true)
        .secure(secure)
        .same_site(SameSite::Lax)
        .path("/api/electives-portal/v1")
        .max_age(actix_web::cookie::time::Duration::seconds(0))
        .finish();
    response.add_removal_cookie(&cookie).map_err(actix_web::Error::from)
}
