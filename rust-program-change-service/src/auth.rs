use actix_web::HttpRequest;
use jsonwebtoken::{decode, Algorithm, DecodingKey, Validation};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::{errors::ApiError, state::AppState};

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

pub fn extract_bearer_token(request: &HttpRequest) -> Option<String> {
    let header = request.headers().get("authorization")?.to_str().ok()?;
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
    // Read Bearer token first, then cookie as fallback
    let token_value: String = if let Some(bearer) = extract_bearer_token(request) {
        bearer
    } else if let Some(cookie) = request.cookie("electives_session") {
        cookie.value().to_owned()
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

pub fn require_staff(request: &HttpRequest, state: &AppState) -> Result<StaffClaims, ApiError> {
    let token = request
        .headers()
        .get("x-staff-assertion")
        .and_then(|value| value.to_str().ok())
        .ok_or(ApiError::Forbidden("Staff authorization required"))?;

    let mut validation = Validation::new(Algorithm::HS256);
    validation.set_audience(&["program-change-service"]);
    validation.set_required_spec_claims(&["exp", "iat", "sub", "aud"]);

    let claims = decode::<StaffClaims>(
        token,
        &DecodingKey::from_secret(state.config.staff_assertion_key.as_ref()),
        &validation,
    )
    .map_err(|_| ApiError::Forbidden("Staff authorization required"))?
    .claims;

    if claims.sub.trim().is_empty() {
        return Err(ApiError::Forbidden("Staff authorization required"));
    }

    Ok(claims)
}

pub fn require_admin(request: &HttpRequest, state: &AppState) -> Result<StaffClaims, ApiError> {
    let claims = require_staff(request, state)?;
    if claims.role != "admin" {
        return Err(ApiError::Forbidden("Administrator access required"));
    }
    Ok(claims)
}

pub fn staff_user_id(claims: &StaffClaims) -> Result<i32, ApiError> {
    claims
        .sub
        .parse::<i32>()
        .map_err(|_| ApiError::Forbidden("Staff authorization required"))
}
