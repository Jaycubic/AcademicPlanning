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
use crate::models::{AppError, AppResult, PortalClaims};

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

    // ── 3.5 Acquire temporary upload lock to prevent concurrent uploads ──────
    let lock_acquired = cache::acquire_upload_lock(&state.redis, student_id, 20).await
        .unwrap_or(true);

    if !lock_acquired {
        tracing::warn!(student_id, "Upload rejected — concurrent upload in progress");
        return Err(AppError::BadRequest("An upload is already in progress for this student ID. Please wait a moment.".into()));
    }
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

    // Create directory if it doesn't exist
    if !photo_dir.exists() {
        if let Err(e) = std::fs::create_dir_all(photo_dir) {
            tracing::error!(student_id, ?photo_dir, "Failed to create photo directory: {}", e);
            return Err(AppError::Internal(anyhow::anyhow!("Failed to create photo directory: {}", e)));
        }
    } else {
        // Clean up any existing files for this student_id (e.g., 240951.jpg, 240951.PNG, 240951.jpeg)
        let prefix = format!("{}.", student_id);
        if let Ok(entries) = std::fs::read_dir(photo_dir) {
            for entry in entries.flatten() {
                let file_name = entry.file_name();
                let name_str = file_name.to_string_lossy();
                if name_str.starts_with(&prefix) {
                    let old_file_path = entry.path();
                    if let Err(e) = std::fs::remove_file(&old_file_path) {
                        tracing::warn!(student_id, file = %old_file_path.display(), "Could not delete old photo file: {}", e);
                    } else {
                        tracing::info!(student_id, file = %old_file_path.display(), "Deleted existing photo file prior to replace");
                    }
                }
            }
        }
    }

    let photo_path = photo_dir.join(format!("{}.jpg", student_id));
    if let Err(e) = std::fs::write(&photo_path, &jpeg_buf) {
        tracing::error!(student_id, ?photo_path, "CRITICAL: Could not write photo to disk: {}", e);
        return Err(AppError::Internal(anyhow::anyhow!("Failed to save photo to disk: {}", e)));
    } else {
        tracing::info!(student_id, path = %photo_path.display(), bytes = jpeg_buf.len(), "Photo successfully written to disk");
    }

    // ── 8. Update DOB, BloodGroup, and Photo in MySQL ────────────────────────
    let mut updates: Vec<String> = Vec::new();
    let mut bind_dob = false;
    let mut bind_blood_group = false;

    // Log received values for debugging
    tracing::info!(
        student_id,
        dob_received = ?dob,
        blood_group_received = ?blood_group,
        "Raw field values received from multipart form"
    );

    // Always update Photo column with the student ID string and record upload timestamp
    updates.push("Photo = ?".to_string());
    updates.push("Photo_Uploaded_At = NOW()".to_string());

    if let Some(ref dob_val) = dob {
        let trimmed = dob_val.trim();
        if !trimmed.is_empty() && chrono::NaiveDate::parse_from_str(trimmed, "%Y-%m-%d").is_ok() {
            updates.push("DOB = ?".to_string());
            bind_dob = true;
        } else {
            tracing::warn!(student_id, raw_dob = %dob_val, "DOB skipped — empty or invalid format (expected YYYY-MM-DD)");
        }
    } else {
        tracing::warn!(student_id, "DOB field not present in multipart form");
    }

    if let Some(ref bg_val) = blood_group {
        let trimmed = bg_val.trim();
        if !trimmed.is_empty() {
            let valid_groups = ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"];
            if valid_groups.contains(&trimmed) {
                updates.push("BloodGroup = ?".to_string());
                bind_blood_group = true;
            } else {
                tracing::warn!(student_id, raw_blood_group = %bg_val, "BloodGroup skipped — not in valid list");
            }
        } else {
            tracing::warn!(student_id, "BloodGroup skipped — empty string");
        }
    } else {
        tracing::warn!(student_id, "BloodGroup field not present in multipart form");
    }

    let sql = format!(
        "UPDATE studentdata SET {} WHERE `Student Cvue No.` = ?",
        updates.join(", ")
    );

    let photo_col_val = format!("{}", student_id);
    let mut q = sqlx::query::<sqlx::MySql>(&sql)
        .bind(photo_col_val);

    let mut bound_dob_val = String::new();
    let mut bound_bg_val = String::new();

    if bind_dob {
        if let Some(ref dob_val) = dob {
            let datetime_str = format!("{} 00:00:00", dob_val.trim());
            bound_dob_val = datetime_str.clone();
            q = q.bind(datetime_str);
        }
    }

    if bind_blood_group {
        let bg = blood_group.clone().unwrap_or_default();
        bound_bg_val = bg.clone();
        q = q.bind(bg);
    }

    let db_res = q.bind(student_id as i32)
        .execute(&state.db)
        .await
        .map_err(AppError::Db)?;

    let rows_affected = db_res.rows_affected();
    tracing::info!(
        student_id,
        sql = %sql,
        rows_affected,
        bound_dob = %bound_dob_val,
        bound_blood_group = %bound_bg_val,
        "DB UPDATE completed"
    );

    // ── 10. Revoke token (one-time use) & release lock ───────────────────────
    cache::revoke_token(&state.redis, student_id).await
        .map_err(|e| AppError::Internal(e))?;

    let _ = cache::release_upload_lock(&state.redis, student_id).await;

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

    tracing::info!("download endpoint called: auth_header is empty={}", auth_header.is_empty());

    let token = if auth_header.starts_with("Bearer ") {
        &auth_header[7..]
    } else {
        tracing::error!("download failed: missing or invalid Authorization header");
        return Err(AppError::Unauthorized("Missing or invalid Authorization header".into()));
    };

    let mut validation = Validation::new(Algorithm::HS256);
    validation.set_issuer(&["photo-portal"]);

    let token_data = decode::<PortalClaims>(
        token,
        &DecodingKey::from_secret(state.config.photo_jwt_secret.as_bytes()),
        &validation,
    )
    .map_err(|e| {
        tracing::error!("download failed: token decoding error: {}", e);
        AppError::Unauthorized(format!("Invalid or expired token: {}", e))
    })?;

    let claims = token_data.claims;
    let student_id = claims.sub;

    tracing::info!(student_id, "Portal JWT token successfully decoded. Issuer: '{}', Exp: {}, IP: '{}'", claims.iss, claims.exp, claims.ip);

    // Verify IP binding
    let client_ip = req
        .connection_info()
        .realip_remote_addr()
        .unwrap_or("unknown")
        .to_string();

    tracing::info!(student_id, "Client IP: '{}', Token IP: '{}'", client_ip, claims.ip);

    if claims.ip != client_ip {
        tracing::error!(student_id, "download failed: client IP '{}' does not match token IP '{}'", client_ip, claims.ip);
        return Err(AppError::Unauthorized("Session IP mismatch — please validate again".into()));
    }

    // Verify token exists in Redis (not already revoked)
    let token_valid = cache::token_exists(&state.redis, student_id).await
        .map_err(|e| {
            tracing::error!(student_id, "download failed: Redis error checking token: {}", e);
            AppError::Internal(e)
        })?;

    if !token_valid {
        tracing::error!(student_id, "download failed: token not found in Redis or already revoked");
        return Err(AppError::Unauthorized("Token has been revoked or expired".into()));
    }

    // Scan for existing photo file using student_id prefix (e.g. 240951.jpg, 240951.png, 240951.JPEG)
    let photo_dir = Path::new(&state.config.photo_dir);
    let mut found_path = None;
    let mut mime_type = "image/jpeg";

    tracing::info!(student_id, "Scanning photo directory for existing photo: '{}'", photo_dir.display());

    if photo_dir.exists() {
        let prefix = format!("{}.", student_id);
        if let Ok(entries) = std::fs::read_dir(photo_dir) {
            for entry in entries.flatten() {
                let file_name = entry.file_name();
                let name_str = file_name.to_string_lossy();
                if name_str.starts_with(&prefix) {
                    let path = entry.path();
                    let ext = path.extension()
                        .map(|e| e.to_string_lossy().to_lowercase())
                        .unwrap_or_default();
                    if ext == "png" {
                        mime_type = "image/png";
                    }
                    found_path = Some(path);
                    break;
                }
            }
        }
    }

    let path = match found_path {
        Some(p) => p,
        None => {
            tracing::error!(student_id, "download failed: no photo file found on disk in '{}' with extensions jpg/jpeg/png", photo_dir.display());
            return Err(AppError::NotFound("Profile photo file not found on disk".into()));
        }
    };

    // Read file bytes
    tracing::info!(student_id, "Reading photo file: '{}'", path.display());
    let bytes = std::fs::read(&path)
        .map_err(|e| {
            tracing::error!(student_id, "download failed: filesystem read error for '{}': {}", path.display(), e);
            AppError::Internal(anyhow::anyhow!("Failed to read photo: {}", e))
        })?;

    tracing::info!(student_id, "Serving photo successfully: {} bytes, mime_type='{}'", bytes.len(), mime_type);

    Ok(HttpResponse::Ok()
        .content_type(mime_type)
        .insert_header(("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0"))
        .insert_header(("Pragma", "no-cache"))
        .insert_header(("Expires", "0"))
        .body(bytes))
}
