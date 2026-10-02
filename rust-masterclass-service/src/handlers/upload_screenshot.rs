// rust-masterclass-service/src/handlers/upload_screenshot.rs
// Handler for POST /api/masterclass/upload-screenshot
// Synchronously validates screenshot quality (blur/sharpness, dimensions, file size)
// and stages the raw image to disk. Date verification and UTR extraction are handled
// by the background worker so students can comfortably upload screenshots without delay.

use actix_multipart::Multipart;
use actix_web::{web, HttpResponse, Responder};
use futures_util::StreamExt;
use std::path::Path;
use std::time::Instant;
use uuid::Uuid;

use crate::handlers::AppState;
use crate::quality::check_quality;

pub async fn upload_screenshot(
    state: web::Data<AppState>,
    mut payload: Multipart,
) -> Result<impl Responder, actix_web::Error> {
    let start_time = Instant::now();

    let mut screenshot_bytes: Option<Vec<u8>> = None;
    let mut original_filename: Option<String> = None;
    let max_bytes = state.config.quality_max_file_size_bytes;

    while let Some(item) = payload.next().await {
        let mut field = match item {
            Ok(f) => f,
            Err(e) => {
                tracing::warn!(error = %e, "Multipart parse error");
                return Ok(HttpResponse::BadRequest().json(serde_json::json!({
                    "quality_passed": false,
                    "reasons": [format!("Invalid multipart payload: {}", e)]
                })));
            }
        };

        let field_name = field
            .content_disposition()
            .and_then(|cd| cd.get_name())
            .unwrap_or("")
            .to_string();

        if field_name == "screenshot" || field_name == "file" || field_name.is_empty() {
            if let Some(filename) = field.content_disposition().and_then(|cd| cd.get_filename()) {
                original_filename = Some(filename.to_string());
            }

            let mut buf = Vec::new();
            while let Some(chunk) = field.next().await {
                let data = match chunk {
                    Ok(d) => d,
                    Err(e) => {
                        tracing::warn!(error = %e, "Error reading upload stream chunk");
                        return Ok(HttpResponse::BadRequest().json(serde_json::json!({
                            "quality_passed": false,
                            "reasons": ["Error reading uploaded file data. Please try again."]
                        })));
                    }
                };

                buf.extend_from_slice(&data);
                if buf.len() > max_bytes {
                    return Ok(HttpResponse::BadRequest().json(serde_json::json!({
                        "quality_passed": false,
                        "reasons": [format!("File exceeds maximum size of {}MB", max_bytes / (1024 * 1024))]
                    })));
                }
            }

            if !buf.is_empty() {
                screenshot_bytes = Some(buf);
                break;
            }
        } else {
            // Drain unneeded fields
            while field.next().await.is_some() {}
        }
    }

    let bytes = match screenshot_bytes {
        Some(b) if !b.is_empty() => b,
        _ => {
            return Ok(HttpResponse::BadRequest().json(serde_json::json!({
                "quality_passed": false,
                "reasons": ["No screenshot file provided in upload"]
            })));
        }
    };

    // Run deterministic quality gate checks
    let quality_result = check_quality(&bytes, &state.quality_config);

    if !quality_result.passed {
        let elapsed_ms = start_time.elapsed().as_millis();
        tracing::info!(
            elapsed_ms,
            reasons = ?quality_result.reasons,
            file_size_bytes = bytes.len(),
            "Screenshot quality gate rejected image"
        );
        return Ok(HttpResponse::BadRequest().json(serde_json::json!({
            "quality_passed": false,
            "reasons": quality_result.reasons
        })));
    }

    // Generate unique reference ID
    let file_uuid = Uuid::new_v4();
    let ext = quality_result.format.as_deref().unwrap_or("jpg");
    let screenshot_ref = format!("{}.{}", file_uuid, ext);

    // Save full-resolution image to staging directory
    let staging_dir = Path::new(&state.config.screenshot_staging_dir);
    if let Err(e) = tokio::fs::create_dir_all(staging_dir).await {
        tracing::error!(error = %e, dir = ?staging_dir, "Failed to create screenshot staging directory");
        return Ok(HttpResponse::InternalServerError().json(serde_json::json!({
            "error": "Failed to stage screenshot on server"
        })));
    }

    let target_path = staging_dir.join(&screenshot_ref);
    if let Err(e) = tokio::fs::write(&target_path, &bytes).await {
        tracing::error!(error = %e, path = ?target_path, "Failed to write staged screenshot to disk");
        return Ok(HttpResponse::InternalServerError().json(serde_json::json!({
            "error": "Failed to save screenshot"
        })));
    }

    let elapsed_ms = start_time.elapsed().as_millis();
    tracing::info!(
        elapsed_ms,
        screenshot_ref = %screenshot_ref,
        original_filename = ?original_filename,
        file_size_kb = bytes.len() / 1024,
        width = quality_result.width,
        height = quality_result.height,
        sharpness = quality_result.sharpness,
        "Screenshot passed quality gate (sharpness/blur check) and staged successfully"
    );

    Ok(HttpResponse::Ok().json(serde_json::json!({
        "screenshot_ref": screenshot_ref,
        "quality_passed": true,
        "checks": quality_result.to_checks()
    })))
}
