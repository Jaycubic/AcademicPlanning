// src/handlers/validate.rs
// POST /api/photo/validate
//
// Validates a student ID against the MySQL studentdata table.
// On success, issues a short-lived JWT (20 min) scoped to that student,
// stores it in Redis, and returns prefilled student info.

use actix_web::{web, HttpRequest, HttpResponse};
use chrono::Utc;
use jsonwebtoken::{encode, Header, EncodingKey, decode, DecodingKey, Validation, Algorithm};
use std::path::Path;

use crate::cache;
use crate::handlers::AppState;
use crate::models::{AppError, AppResult, StudentRow, StudentInfoResponse, ValidateRequest, PortalClaims};

pub async fn validate(
    state: web::Data<AppState>,
    req:   HttpRequest,
    body:  web::Json<ValidateRequest>,
) -> AppResult<HttpResponse> {
    // ── 1. Extract client IP ──────────────────────────────────────────────────
    let client_ip = req
        .connection_info()
        .realip_remote_addr()
        .unwrap_or("unknown")
        .to_string();

    // ── 2. Rate limit check (5 per 15 min per IP) ────────────────────────────
    let (count, allowed) = cache::check_rate_limit(&state.redis, &client_ip).await
        .map_err(|e| AppError::Internal(e))?;

    if !allowed {
        return Err(AppError::RateLimited(format!(
            "Too many validation attempts ({}). Please try again later.", count
        )));
    }

    let student_id = body.student_id;
    tracing::info!(student_id, ip = %client_ip, "Validating student ID");

    // ── 3. Query MySQL ───────────────────────────────────────────────────────
    let row: Option<StudentRow> = sqlx::query_as::<sqlx::MySql, StudentRow>(
        r#"SELECT `Student Name`, `Email ID`, `Student Cvue No.`, `DOB`, `BloodGroup`, `Batch`, `Photo`
           FROM studentdata
           WHERE `Student Cvue No.` = ?"#
    )
    .bind(student_id as i32)
    .fetch_optional(&state.db)
    .await
    .map_err(AppError::Db)?;

    let student = row.ok_or_else(|| {
        AppError::NotFound(format!("Student with ID {} not found", student_id))
    })?;

    // ── 4. Check if photo already exists in database and on disk ─────────────
    let has_existing_photo = match &student.photo {
        Some(photo_str) => {
            let trimmed = photo_str.trim();
            if trimmed.is_empty() {
                false
            } else {
                let file_name = if trimmed.contains('/') || trimmed.contains('\\') {
                    std::path::Path::new(trimmed)
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or(trimmed)
                } else {
                    trimmed
                };

                let photo_dir = std::path::Path::new(&state.config.photo_dir);
                if !photo_dir.exists() {
                    true
                } else {
                    let has_ext = file_name.len() > 4 && (
                        file_name.ends_with(".jpg") ||
                        file_name.ends_with(".jpeg") ||
                        file_name.ends_with(".png")
                    );

                    if has_ext {
                        photo_dir.join(file_name).exists() || {
                            let raw_path = std::path::Path::new(trimmed);
                            raw_path.is_absolute() && raw_path.exists()
                        }
                    } else {
                        ["jpg", "jpeg", "png"].iter().any(|ext| {
                            photo_dir.join(format!("{}.{}", file_name, ext)).exists()
                        })
                    }
                }
            }
        }
        None => false,
    };

    // ── 5. Generate portal JWT ───────────────────────────────────────────────
    let now = Utc::now().timestamp() as usize;
    let claims = PortalClaims {
        sub: student_id,
        iss: "photo-portal".to_string(),
        ip:  client_ip.clone(),
        exp: now + 1200, // 20 minutes
        iat: now,
    };

    let token = encode(
        &Header::default(),
        &claims,
        &EncodingKey::from_secret(state.config.photo_jwt_secret.as_bytes()),
    )
    .map_err(|e| AppError::Internal(anyhow::anyhow!("JWT encode error: {}", e)))?;

    // ── 6. Store token in Redis ──────────────────────────────────────────────
    cache::store_token(&state.redis, student_id, &token).await
        .map_err(|e| AppError::Internal(e))?;

    // ── 7. Build response ────────────────────────────────────────────────────
    let info = StudentInfoResponse {
        student_name: student.student_name.unwrap_or_default(),
        email: student.email_id.unwrap_or_default(),
        student_id: student.student_cvue_no.unwrap_or(student_id as i32),
        dob: student.dob.map(|d| d.format("%Y-%m-%d").to_string()),
        blood_group: student.blood_group,
        batch: student.batch.unwrap_or_default(),
        has_existing_photo,
    };

    tracing::info!(student_id, "Validation successful — token issued");

    Ok(HttpResponse::Ok().json(serde_json::json!({
        "token": token,
        "student": info,
        "expires_in": 1200,
    })))
}

/// POST /api/photo/logout
/// Revokes the portal JWT by deleting it from Redis immediately.
pub async fn logout(
    state: web::Data<AppState>,
    req:   HttpRequest,
) -> AppResult<HttpResponse> {
    let auth_header = req
        .headers()
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");

    let token = if auth_header.starts_with("Bearer ") {
        &auth_header[7..]
    } else {
        return Err(AppError::Unauthorized("Missing or invalid Authorization header".into()));
    };

    let mut validation = Validation::new(Algorithm::HS256);
    validation.set_issuer(&["photo-portal"]);

    let token_data = decode::<PortalClaims>(
        token,
        &DecodingKey::from_secret(state.config.photo_jwt_secret.as_bytes()),
        &validation,
    )
    .map_err(|e| AppError::Unauthorized(format!("Invalid or expired token: {}", e)))?;

    let claims = token_data.claims;
    let student_id = claims.sub;

    // Verify IP binding
    let client_ip = req
        .connection_info()
        .realip_remote_addr()
        .unwrap_or("unknown")
        .to_string();

    if claims.ip != client_ip {
        return Err(AppError::Unauthorized("Session IP mismatch — please validate again".into()));
    }

    // Revoke token from Redis
    cache::revoke_token(&state.redis, student_id).await
        .map_err(|e| AppError::Internal(e))?;

    tracing::info!(student_id, "User successfully logged out, token revoked");

    Ok(HttpResponse::Ok().json(serde_json::json!({
        "message": "Session terminated successfully"
    })))
}
