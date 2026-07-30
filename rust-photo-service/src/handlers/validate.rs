// src/handlers/validate.rs
// POST /api/photo/validate
//
// Validates a student ID against the MySQL studentdata table.
// On success, issues a short-lived JWT (20 min) scoped to that student,
// and returns prefilled student info.

use actix_web::{web, HttpRequest, HttpResponse};
use chrono::Utc;
use jsonwebtoken::{encode, Header, EncodingKey, decode, DecodingKey, Validation, Algorithm};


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

    let student_id = body.student_id;
    tracing::info!(student_id, ip = %client_ip, "Validating student ID");

    // ── 2. Query MySQL ───────────────────────────────────────────────────────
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

    // ── 3. Check if photo already exists on disk ─────────────────────────────
    let photo_dir = std::path::Path::new(&state.config.photo_dir);
    let has_existing_photo = if photo_dir.exists() {
        ["jpg", "jpeg", "png"].iter().any(|ext| {
            photo_dir.join(format!("{}.{}", student_id, ext)).exists()
        })
    } else {
        // Fallback for local dev if directory doesn't exist: check DB column Photo
        match &student.photo {
            Some(photo_str) => !photo_str.trim().is_empty(),
            None => false,
        }
    };

    // ── 4. Generate portal JWT ───────────────────────────────────────────────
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

    // ── 5. Build response ────────────────────────────────────────────────────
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
/// Validates and terminates portal JWT session statelessly.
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

    tracing::info!(student_id, "User successfully logged out");

    Ok(HttpResponse::Ok().json(serde_json::json!({
        "message": "Session terminated successfully"
    })))
}
