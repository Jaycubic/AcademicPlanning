// src/handlers/validate.rs
// POST /api/photo/validate
//
// Validates a student ID against the MySQL studentdata table.
// On success, issues a short-lived JWT (20 min) scoped to that student,
// stores it in Redis, and returns prefilled student info.

use actix_web::{web, HttpRequest, HttpResponse};
use chrono::Utc;
use jsonwebtoken::{encode, Header, EncodingKey};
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

    // ── 4. Check if photo already exists on disk ─────────────────────────────
    let has_existing_photo = ["jpg", "jpeg", "png"].iter().any(|ext| {
        Path::new(&state.config.photo_dir)
            .join(format!("{}.{}", student_id, ext))
            .exists()
    });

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
