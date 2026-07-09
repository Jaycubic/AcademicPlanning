// src/handlers/upload.rs
// POST /api/photo/upload
//
// Accepts multipart form data: photo file + dob + blood_group.
// Validates the portal JWT, processes the photo (resize, format check),
// saves to disk, updates DOB/BloodGroup in MySQL, revokes the token.

use actix_multipart::Multipart;
use actix_web::{web, HttpRequest, HttpResponse};
use futures_util::StreamExt;
use image::ImageFormat;
use jsonwebtoken::{decode, DecodingKey, Validation, Algorithm};
use std::io::Cursor;
use std::path::Path;

use crate::cache;
use crate::handlers::AppState;
use crate::models::{AppError, AppResult, PortalClaims, StudentRow};

/// Maximum dimension for the saved photo (width or height).
const MAX_WIDTH: u32 = 600;
const MAX_HEIGHT: u32 = 800;

pub async fn upload(
    state:   web::Data<AppState>,
    req:     HttpRequest,
    mut payload: Multipart,
) -> AppResult<HttpResponse> {
    // ── 1. Extract and verify portal JWT ──────────────────────────────────────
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

    // ── 2. Verify IP binding ─────────────────────────────────────────────────
    let client_ip = req
        .connection_info()
        .realip_remote_addr()
        .unwrap_or("unknown")
        .to_string();

    if claims.ip != client_ip {
        tracing::warn!(
            student_id,
            expected_ip = %claims.ip,
            actual_ip = %client_ip,
            "IP mismatch on upload"
        );
        return Err(AppError::Unauthorized("Session IP mismatch — please validate again".into()));
    }

    // ── 3. Check token exists in Redis (not already revoked) ─────────────────
    let token_valid = cache::token_exists(&state.redis, student_id).await
        .map_err(|e| AppError::Internal(e))?;

    if !token_valid {
        return Err(AppError::Unauthorized("Token has been revoked or expired".into()));
    }

    // ── 4. Parse multipart form ──────────────────────────────────────────────
    let mut photo_bytes: Option<Vec<u8>> = None;
    let mut dob: Option<String> = None;
    let mut blood_group: Option<String> = None;

    while let Some(item) = payload.next().await {
        let mut field = item.map_err(|e| AppError::BadRequest(format!("Multipart error: {}", e)))?;
        let field_name = field
            .content_disposition()
            .and_then(|cd| cd.get_name())
            .unwrap_or("")
            .to_string();

        match field_name.as_str() {
            "photo" => {
                let mut buf = Vec::new();
                while let Some(chunk) = field.next().await {
                    let data = chunk.map_err(|e| AppError::BadRequest(format!("Read error: {}", e)))?;
                    buf.extend_from_slice(&data);

                    // Enforce max size during streaming (fail fast)
                    if buf.len() > state.config.max_photo_bytes {
                        return Err(AppError::PayloadTooLarge(format!(
                            "Photo exceeds {}MB limit",
                            state.config.max_photo_bytes / (1024 * 1024)
                        )));
                    }
                }
                if !buf.is_empty() {
                    photo_bytes = Some(buf);
                }
            }
            "dob" => {
                let mut buf = Vec::new();
                while let Some(chunk) = field.next().await {
                    let data = chunk.map_err(|e| AppError::BadRequest(format!("Read error: {}", e)))?;
                    buf.extend_from_slice(&data);
                }
                dob = Some(String::from_utf8_lossy(&buf).to_string());
            }
            "bloodGroup" => {
                let mut buf = Vec::new();
                while let Some(chunk) = field.next().await {
                    let data = chunk.map_err(|e| AppError::BadRequest(format!("Read error: {}", e)))?;
                    buf.extend_from_slice(&data);
                }
                blood_group = Some(String::from_utf8_lossy(&buf).to_string());
            }
            _ => {
                // Skip unknown fields
                while field.next().await.is_some() {}
            }
        }
    }

    let photo_data = photo_bytes.ok_or_else(|| {
        AppError::BadRequest("No photo file provided".into())
    })?;

    tracing::info!(student_id, bytes = photo_data.len(), "Processing photo upload");

    // ── 5. Validate photo magic bytes ────────────────────────────────────────
    let is_jpeg = photo_data.len() >= 3 && photo_data[0] == 0xFF && photo_data[1] == 0xD8 && photo_data[2] == 0xFF;
    let is_png  = photo_data.len() >= 4 && photo_data[0..4] == [0x89, 0x50, 0x4E, 0x47];

    if !is_jpeg && !is_png {
        return Err(AppError::BadRequest(
            "Invalid file type. Only JPEG and PNG images are allowed.".into()
        ));
    }

    // ── 6. Process image: decode, resize, convert to JPEG ────────────────────
    let img = image::load_from_memory(&photo_data)
        .map_err(|e| AppError::BadRequest(format!("Failed to decode image: {}", e)))?;

    // Resize if larger than MAX dimensions (preserving aspect ratio)
    let resized = if img.width() > MAX_WIDTH || img.height() > MAX_HEIGHT {
        img.resize(MAX_WIDTH, MAX_HEIGHT, image::imageops::FilterType::Lanczos3)
    } else {
        img
    };

    // Encode as JPEG (quality 90)
    let mut jpeg_buf = Vec::new();
    let mut cursor = Cursor::new(&mut jpeg_buf);
    resized
        .write_to(&mut cursor, ImageFormat::Jpeg)
        .map_err(|e| AppError::Internal(anyhow::anyhow!("Image encode error: {}", e)))?;

    // ── 7. Save the new photo to disk ────────────────────────────────────────
    let photo_dir = Path::new(&state.config.photo_dir);
    for ext in &["jpg", "jpeg", "png"] {
        let old_file = photo_dir.join(format!("{}.{}", student_id, ext));
        if old_file.exists() {
            let _ = std::fs::remove_file(&old_file);
        }
    }
    let photo_path = photo_dir.join(format!("{}.jpg", student_id));
    if let Err(e) = std::fs::write(&photo_path, &jpeg_buf) {
        tracing::warn!(student_id, ?photo_path, "Could not write photo to disk: {}", e);
    } else {
        tracing::info!(student_id, path = %photo_path.display(), "Photo written to disk");
    }

    // ── 8. Update DOB, BloodGroup, and Photo in MySQL ────────────────────────
    let mut updates: Vec<String> = Vec::new();
    let mut bind_dob = false;
    let mut bind_blood_group = false;

    // Always update Photo column with the student ID string
    updates.push("Photo = ?".to_string());

    if let Some(ref dob_val) = dob {
        let trimmed = dob_val.trim();
        if !trimmed.is_empty() && chrono::NaiveDate::parse_from_str(trimmed, "%Y-%m-%d").is_ok() {
            updates.push("DOB = ?".to_string());
            bind_dob = true;
        }
    }

    if let Some(ref bg_val) = blood_group {
        let trimmed = bg_val.trim();
        if !trimmed.is_empty() {
            let valid_groups = ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"];
            if valid_groups.contains(&trimmed) {
                updates.push("BloodGroup = ?".to_string());
                bind_blood_group = true;
            }
        }
    }

    let sql = format!(
        "UPDATE studentdata SET {} WHERE `Student Cvue No.` = ?",
        updates.join(", ")
    );

    let photo_col_val = format!("{}", student_id);
    let mut q = sqlx::query::<sqlx::MySql>(&sql)
        .bind(photo_col_val);

    if bind_dob {
        if let Some(ref dob_val) = dob {
            let datetime_str = format!("{} 00:00:00", dob_val.trim());
            q = q.bind(datetime_str);
        }
    }

    if bind_blood_group {
        q = q.bind(blood_group.clone().unwrap_or_default());
    }

    q.bind(student_id as i32)
        .execute(&state.db)
        .await
        .map_err(AppError::Db)?;

    tracing::info!(student_id, updates = ?updates, "Updated student photo ID and fields in DB");

    // ── 10. Revoke token (one-time use) ──────────────────────────────────────
    cache::revoke_token(&state.redis, student_id).await
        .map_err(|e| AppError::Internal(e))?;

    // ── 11. Flush student cache ──────────────────────────────────────────────
    if let Err(e) = cache::flush_student_cache(&state.redis).await {
        tracing::warn!("Cache flush warning: {}", e);
    }

    Ok(HttpResponse::Ok().json(serde_json::json!({
        "message": "Photo uploaded successfully",
        "student_id": student_id,
    })))
}

/// GET /api/photo/download
/// Serves the existing student profile photo from disk securely using the portal JWT.
pub async fn download(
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

    // Verify token exists in Redis (not already revoked)
    let token_valid = cache::token_exists(&state.redis, student_id).await
        .map_err(|e| AppError::Internal(e))?;

    if !token_valid {
        return Err(AppError::Unauthorized("Token has been revoked or expired".into()));
    }

    // Query student database to get the Photo column filename reference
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

    let photo_val = student.photo.ok_or_else(|| {
        AppError::NotFound("No profile photo assigned in database".into())
    })?;

    let trimmed_photo = photo_val.trim();
    if trimmed_photo.is_empty() {
        return Err(AppError::NotFound("Profile photo record is empty in database".into()));
    }

    // Resolve path referencing the database column value
    let photo_dir = Path::new(&state.config.photo_dir);
    let mut found_path = None;
    let mut mime_type = "image/jpeg";

    let file_name = if trimmed_photo.contains('/') || trimmed_photo.contains('\\') {
        Path::new(trimmed_photo)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(trimmed_photo)
    } else {
        trimmed_photo
    };

    let has_ext = file_name.len() > 4 && (
        file_name.ends_with(".jpg") ||
        file_name.ends_with(".jpeg") ||
        file_name.ends_with(".png")
    );

    if has_ext {
        let path = photo_dir.join(file_name);
        if path.exists() {
            found_path = Some(path);
            if file_name.ends_with(".png") {
                mime_type = "image/png";
            }
        } else {
            let raw_path = Path::new(trimmed_photo);
            if raw_path.is_absolute() && raw_path.exists() {
                found_path = Some(raw_path.to_path_buf());
                if trimmed_photo.ends_with(".png") {
                    mime_type = "image/png";
                }
            }
        }
    } else {
        for ext in &["jpg", "jpeg", "png"] {
            let path = photo_dir.join(format!("{}.{}", file_name, ext));
            if path.exists() {
                found_path = Some(path);
                if *ext == "png" {
                    mime_type = "image/png";
                }
                break;
            }
        }
    }

    let path = match found_path {
        Some(p) => p,
        None => return Err(AppError::NotFound("Profile photo file not found on disk".into())),
    };

    // Read file bytes
    let bytes = std::fs::read(&path)
        .map_err(|e| AppError::Internal(anyhow::anyhow!("Failed to read photo: {}", e)))?;

    Ok(HttpResponse::Ok()
        .content_type(mime_type)
        .body(bytes))
}
