use actix_web::{web, HttpRequest, HttpResponse};
use chrono::{Duration, Utc};
use hmac::{Hmac, Mac};
use rand::rngs::OsRng;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::Row;
use subtle::ConstantTimeEq;
use uuid::Uuid;

use crate::{
    auth::{self as session_auth, require_same_origin, require_student_session},
    errors::ApiError,
    state::AppState,
};

type HmacSha256 = Hmac<Sha256>;

const GENERIC_MESSAGE: &str =
    "If the details match an eligible student record, a verification code request has been received.";

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RequestCode {
    #[serde(rename = "studentId")]
    student_id: String,
    #[serde(default)]
    resend: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CodeStatusRequest {
    #[serde(rename = "challengeId")]
    challenge_id: Uuid,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct VerifyCode {
    #[serde(rename = "studentId")]
    student_id: String,
    #[serde(rename = "challengeId")]
    challenge_id: Uuid,
    code: String,
}

#[derive(Serialize)]
struct GenericResponse {
    data: GenericData,
}

#[derive(Serialize)]
struct GenericData {
    message: &'static str,
    #[serde(rename = "resendAfterSeconds")]
    resend_after_seconds: i64,
    #[serde(rename = "challengeId")]
    challenge_id: Uuid,
}

pub async fn request_code(
    request: HttpRequest,
    state: web::Data<AppState>,
    body: web::Json<RequestCode>,
) -> Result<HttpResponse, ApiError> {
    require_same_origin(&request, &state)?;
    let student_id = body.student_id.as_str();
    if student_id.is_empty()
        || student_id.trim() != student_id
        || student_id.len() > 64
        || !student_id.is_ascii()
    {
        return Err(ApiError::BadRequest("Enter a valid student ID."));
    }

    let ip_hash = request_ip_hash(&request, &state);
    apply_ip_limit(&state, &ip_hash).await?;

    let identity = sqlx::query(
        "SELECT CAST(`Student Cvue No.` AS CHAR) AS student_id, `Email ID` AS email
         FROM studentdata
         WHERE `Student Cvue No.` = ?
         LIMIT 2",
    )
    .bind(student_id)
    .fetch_all(&state.mysql)
    .await
    .map_err(|error| {
        tracing::error!(error_kind = ?error, "Identity lookup failed");
        ApiError::Unavailable
    })?;

    if identity.len() != 1 {
        return Ok(generic_response(&state, Uuid::new_v4()));
    }
    let row = &identity[0];
    let canonical_id: Option<String> = row
        .try_get::<String, _>("student_id")
        .or_else(|_| row.try_get::<i64, _>("student_id").map(|n| n.to_string()))
        .or_else(|_| row.try_get::<i32, _>("student_id").map(|n| n.to_string()))
        .ok();
    let email: Option<String> = row.try_get("email").ok();
    let (Some(canonical_id), Some(email)) = (canonical_id, email) else {
        return Ok(generic_response(&state, Uuid::new_v4()));
    };
    if canonical_id != student_id || !valid_email(&email) {
        return Ok(generic_response(&state, Uuid::new_v4()));
    }

    let profile_count: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM app.studentsmajorminor WHERE student_id = $1",
    )
    .bind(&canonical_id)
    .fetch_one(&state.postgres)
    .await?;
    if profile_count != 1 {
        return Ok(generic_response(&state, Uuid::new_v4()));
    }

    let mut transaction = state.postgres.begin().await?;
    let challenge_id = match session_auth::enqueue_code(
        &state,
        &mut transaction,
        &canonical_id,
        &email,
        &ip_hash,
        if body.resend {
            "CODE_RESENT"
        } else {
            "CODE_REQUESTED"
        },
    )
    .await
    {
        Ok(challenge_id) => {
            transaction.commit().await?;
            challenge_id
        }
        Err(ApiError::RateLimited(_)) => {
            transaction.commit().await?;
            let pending_challenge = sqlx::query_scalar(
                "SELECT id FROM app.elective_portal_auth_challenge
                 WHERE student_id = $1 AND state = 'PENDING' AND expires_at > now()
                 ORDER BY created_at DESC LIMIT 1",
            )
            .bind(&canonical_id)
            .fetch_optional(&state.postgres)
            .await?;
            return Ok(generic_response(
                &state,
                pending_challenge.unwrap_or_else(Uuid::new_v4),
            ));
        }
        Err(error) => return Err(error),
    };
    Ok(generic_response(&state, challenge_id))
}

pub async fn code_status(
    request: HttpRequest,
    state: web::Data<AppState>,
    body: web::Json<CodeStatusRequest>,
) -> Result<HttpResponse, ApiError> {
    require_same_origin(&request, &state)?;
    let row = sqlx::query(
        "SELECT status FROM app.elective_portal_email_outbox
         WHERE deduplication_key = $1",
    )
    .bind(body.challenge_id.to_string())
    .fetch_optional(&state.postgres)
    .await?;

    let status = match row {
        Some(row) => {
            let raw_status: String = row.try_get("status").map_err(|_| ApiError::Internal)?;
            match raw_status.as_str() {
                "PENDING" | "SENDING" => "QUEUED",
                "RETRY" => "RETRYING",
                "SENT" => "SENT",
                "DEAD" => "FAILED",
                _ => "UNKNOWN",
            }
        }
        None => "QUEUED",
    };

    Ok(HttpResponse::Ok()
        .insert_header(("Cache-Control", "no-store"))
        .json(serde_json::json!({
            "data": { "status": status }
        })))
}

fn request_ip_hash(request: &HttpRequest, state: &AppState) -> Vec<u8> {
    let ip = request
        .headers()
        .get("x-forwarded-for")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(',').next())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("unknown");
    session_auth::make_ip_hash(state, ip)
}

fn generic_response(state: &AppState, challenge_id: Uuid) -> HttpResponse {
    HttpResponse::Accepted()
        .insert_header(("Cache-Control", "no-store"))
        .json(GenericResponse {
            data: GenericData {
                message: GENERIC_MESSAGE,
                resend_after_seconds: state.config.otp_resend_secs,
                challenge_id,
            },
        })
}

async fn apply_ip_limit(state: &AppState, ip_hash: &[u8]) -> Result<(), ApiError> {
    let now = Utc::now().timestamp();
    let window_start = now.div_euclid(900) * 900;
    let count: i32 = sqlx::query_scalar(
        "INSERT INTO app.elective_portal_rate_limit
           (bucket_hash, window_start, request_count, expires_at)
         VALUES ($1, to_timestamp($2), 1, to_timestamp($2 + 86400))
         ON CONFLICT (bucket_hash, window_start)
         DO UPDATE SET request_count = app.elective_portal_rate_limit.request_count + 1
         RETURNING request_count",
    )
    .bind(ip_hash)
    .bind(window_start)
    .fetch_one(&state.postgres)
    .await?;
    if count > 10 {
        return Err(ApiError::RateLimited(
            "Too many code requests. Try again later.",
        ));
    }
    Ok(())
}

fn valid_email(email: &str) -> bool {
    email.len() <= 254
        && email.is_ascii()
        && !email.chars().any(char::is_whitespace)
        && email.split_once('@').is_some_and(|(local, domain)| {
            !local.is_empty()
                && local.len() <= 64
                && domain.contains('.')
                && !domain.starts_with('.')
                && !domain.ends_with('.')
        })
}

pub async fn verify_code(
    request: HttpRequest,
    state: web::Data<AppState>,
    body: web::Json<VerifyCode>,
) -> Result<HttpResponse, ApiError> {
    require_same_origin(&request, &state)?;
    let student_id = body.student_id.as_str();
    if student_id.is_empty()
        || student_id.trim() != student_id
        || student_id.len() > 64
        || body.code.len() != 8
        || !body.code.bytes().all(|byte| byte.is_ascii_digit())
    {
        return Err(ApiError::Unauthorized("Verification code is invalid or expired."));
    }
    let ip_hash = request_ip_hash(&request, &state);
    let mut transaction = state.postgres.begin().await?;
    let challenge = sqlx::query(
        "SELECT otp_hmac, attempt_count, max_attempts, expires_at, state
         FROM app.elective_portal_auth_challenge
         WHERE id = $1 AND student_id = $2
         FOR UPDATE",
    )
    .bind(body.challenge_id)
    .bind(student_id)
    .fetch_optional(&mut *transaction)
    .await?;
    let Some(challenge) = challenge else {
        session_auth::log_auth_event(
            &mut transaction,
            Some(student_id),
            "LOGIN_FAILED",
            Some(body.challenge_id),
            None,
            Some(&ip_hash),
            serde_json::json!({"reason": "CHALLENGE_NOT_FOUND"}),
        )
        .await
        .map_err(|_| ApiError::Internal)?;
        transaction.commit().await?;
        return Err(ApiError::Unauthorized("Verification code is invalid or expired."));
    };

    let expected: Vec<u8> = challenge.try_get("otp_hmac").map_err(|_| ApiError::Internal)?;
    let attempts: i16 = challenge.try_get("attempt_count").map_err(|_| ApiError::Internal)?;
    let max_attempts: i16 = challenge.try_get("max_attempts").map_err(|_| ApiError::Internal)?;
    let expires_at: chrono::DateTime<Utc> =
        challenge.try_get("expires_at").map_err(|_| ApiError::Internal)?;
    let challenge_state: String = challenge.try_get("state").map_err(|_| ApiError::Internal)?;
    let mut mac = HmacSha256::new_from_slice(state.config.otp_hmac_key.as_ref())
        .map_err(|_| ApiError::Internal)?;
    mac.update(format!("{}:{}", body.challenge_id, body.code).as_bytes());
    let actual = mac.finalize().into_bytes();
    let valid_code = expected.len() == actual.len()
        && bool::from(expected.as_slice().ct_eq(actual.as_slice()));

    if challenge_state != "PENDING" || expires_at <= Utc::now() || attempts >= max_attempts {
        if challenge_state == "PENDING" {
            sqlx::query(
                "UPDATE app.elective_portal_auth_challenge
                 SET state = CASE WHEN attempt_count >= max_attempts THEN 'LOCKED' ELSE 'EXPIRED' END
                 WHERE id = $1",
            )
            .bind(body.challenge_id)
            .execute(&mut *transaction)
            .await?;
        }
        session_auth::log_auth_event(
            &mut transaction,
            Some(student_id),
            "LOGIN_FAILED",
            Some(body.challenge_id),
            None,
            Some(&ip_hash),
            serde_json::json!({"reason": "CODE_EXPIRED_OR_INACTIVE"}),
        )
        .await
        .map_err(|_| ApiError::Internal)?;
        transaction.commit().await?;
        return Err(ApiError::Unauthorized(
            "Verification code is invalid or expired.",
        ));
    }
    if !valid_code {
        sqlx::query(
            "UPDATE app.elective_portal_auth_challenge
             SET attempt_count = attempt_count + 1,
                 state = CASE WHEN attempt_count + 1 >= max_attempts THEN 'LOCKED' ELSE state END,
                 locked_at = CASE WHEN attempt_count + 1 >= max_attempts THEN now() ELSE locked_at END
             WHERE id = $1",
        )
        .bind(body.challenge_id)
        .execute(&mut *transaction)
        .await?;
        session_auth::log_auth_event(
            &mut transaction,
            Some(student_id),
            "LOGIN_FAILED",
            Some(body.challenge_id),
            None,
            Some(&ip_hash),
            serde_json::json!({"reason": "INVALID_CODE", "attempt": attempts + 1}),
        )
        .await
        .map_err(|_| ApiError::Internal)?;
        transaction.commit().await?;
        return Err(ApiError::Unauthorized(
            "Verification code is invalid or expired.",
        ));
    }

    sqlx::query(
        "UPDATE app.elective_portal_auth_challenge
         SET state = 'CONSUMED', consumed_at = now()
         WHERE id = $1 AND state = 'PENDING'",
    )
    .bind(body.challenge_id)
    .execute(&mut *transaction)
    .await?;
    let session_id = Uuid::new_v4();
    let mut token_bytes = [0u8; 32];
    use rand::RngCore;
    OsRng.fill_bytes(&mut token_bytes);
    let token = base64::Engine::encode(
        &base64::engine::general_purpose::URL_SAFE_NO_PAD,
        token_bytes,
    );
    let token_hash = Sha256::digest(token.as_bytes());
    sqlx::query(
        "INSERT INTO app.elective_portal_session
           (id, token_hash, student_id, expires_at)
         VALUES ($1, $2, $3, $4)",
    )
    .bind(session_id)
    .bind(token_hash.as_slice())
    .bind(student_id)
    .bind(Utc::now() + Duration::seconds(state.config.session_absolute_secs))
    .execute(&mut *transaction)
    .await?;
    let profile = sqlx::query(
        "SELECT student_name, degree, batch
         FROM app.studentsmajorminor WHERE student_id = $1 LIMIT 2",
    )
    .bind(student_id)
    .fetch_all(&mut *transaction)
    .await?;
    if profile.len() != 1 {
        transaction.rollback().await?;
        let mut audit_transaction = state.postgres.begin().await?;
        session_auth::log_auth_event(
            &mut audit_transaction,
            Some(student_id),
            "LOGIN_FAILED",
            Some(body.challenge_id),
            Some(session_id),
            Some(&ip_hash),
            serde_json::json!({"reason": "PROFILE_UNAVAILABLE"}),
        )
        .await
        .map_err(|_| ApiError::Internal)?;
        audit_transaction.commit().await?;
        return Err(ApiError::Forbidden(
            "Your academic profile is unavailable. Contact the administrator.",
        ));
    }
    let student_name: Option<String> = profile[0].try_get("student_name").ok();
    let degree: Option<String> = profile[0].try_get("degree").ok();
    let batch: Option<String> = profile[0].try_get("batch").ok();
    session_auth::log_auth_event(
        &mut transaction,
        Some(student_id),
        "LOGIN_SUCCESS",
        Some(body.challenge_id),
        Some(session_id),
        Some(&ip_hash),
        serde_json::json!({}),
    )
    .await
    .map_err(|_| ApiError::Internal)?;
    transaction.commit().await?;

    let mut response = HttpResponse::Ok()
        .insert_header(("Cache-Control", "no-store"))
        .json(serde_json::json!({
            "data": {
                "sessionToken": token,
                "student": {
                    "studentId": student_id,
                    "name": student_name,
                    "degree": degree,
                    "batch": batch
                },
                "expiresAt": (Utc::now() + Duration::seconds(state.config.session_absolute_secs)).to_rfc3339()
            }
        }));
    response.add_cookie(&session_auth::session_cookie(
        &token,
        state.config.cookie_secure,
        state.config.session_absolute_secs,
    ))
    .map_err(|_| ApiError::Internal)?;
    Ok(response)
}

pub async fn logout(
    request: HttpRequest,
    state: web::Data<AppState>,
) -> Result<HttpResponse, ApiError> {
    require_same_origin(&request, &state)?;
    match require_student_session(&request, &state).await {
        Ok(session) => {
            let mut transaction = state.postgres.begin().await?;
            sqlx::query(
                "UPDATE app.elective_portal_session SET revoked_at = now() WHERE id = $1",
            )
            .bind(session.session_id)
            .execute(&mut *transaction)
            .await?;
            session_auth::log_auth_event(
                &mut transaction,
                Some(&session.student_id),
                "LOGOUT",
                None,
                Some(session.session_id),
                None,
                serde_json::json!({}),
            )
            .await
            .map_err(|_| ApiError::Internal)?;
            transaction.commit().await?;
        }
        Err(ApiError::Unauthorized(_)) => {}
        Err(error) => return Err(error),
    }
    let mut response = HttpResponse::NoContent()
        .insert_header(("Cache-Control", "no-store"))
        .finish();
    session_auth::clear_session_cookie(&mut response, state.config.cookie_secure)
        .map_err(|_| ApiError::Internal)?;
    Ok(response)
}

pub async fn session(
    request: HttpRequest,
    state: web::Data<AppState>,
) -> Result<HttpResponse, ApiError> {
    let session = require_student_session(&request, &state).await?;
    let rows = sqlx::query(
        "SELECT student_name, degree, batch
         FROM app.studentsmajorminor WHERE student_id = $1 LIMIT 2",
    )
    .bind(&session.student_id)
    .fetch_all(&state.postgres)
    .await?;
    if rows.len() != 1 {
        return Err(ApiError::Forbidden(
            "Your academic profile is unavailable. Contact the administrator.",
        ));
    }
    Ok(HttpResponse::Ok()
        .insert_header(("Cache-Control", "no-store"))
        .json(serde_json::json!({
            "data": {
                "authenticated": true,
                "student": {
                    "studentId": session.student_id,
                    "name": rows[0].try_get::<Option<String>, _>("student_name").map_err(|_| ApiError::Internal)?,
                    "degree": rows[0].try_get::<Option<String>, _>("degree").map_err(|_| ApiError::Internal)?,
                    "batch": rows[0].try_get::<Option<String>, _>("batch").map_err(|_| ApiError::Internal)?
                }
            }
        })))
}
