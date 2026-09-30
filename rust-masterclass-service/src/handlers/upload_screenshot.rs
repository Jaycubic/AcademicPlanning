// rust-masterclass-service/src/handlers/upload_screenshot.rs
// Handler for POST /api/masterclass/upload-screenshot
// Synchronously validates screenshot quality and stages the raw image to disk.
// Phase 7: After staging, runs a fast Tesseract pass to gate stale/future dates.

use actix_multipart::Multipart;
use actix_web::{web, HttpResponse, Responder};
use chrono::Utc;
use futures_util::StreamExt;
use std::path::Path;
use std::time::Instant;
use uuid::Uuid;

use crate::handlers::AppState;
use crate::ocr::{run_tesseract_on_path, verify_transaction_date, DateStatus};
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
        "Screenshot passed quality gate and staged successfully"
    );

    // ── Phase 7: Stage 1 fast date gate ─────────────────────────────────────
    // Run Tesseract on the newly staged file to extract the date fast.
    // We reject on the spot only for STALE or FUTURE dates.
    // UNDETECTED is allowed through — admin will review via deep pipeline.
    let staged_path_for_date = target_path.to_string_lossy().to_string();
    let submission_time = Utc::now();
    let date_result = tokio::task::spawn_blocking(move || {
        match run_tesseract_on_path(&staged_path_for_date) {
            Ok(raw_text) => verify_transaction_date(&raw_text, submission_time, 48),
            Err(_) => {
                // Tesseract failed — don't block the upload; worker will re-check
                crate::ocr::DateVerificationResult {
                    extracted_date: None,
                    status: DateStatus::Undetected,
                    difference_hours: None,
                }
            }
        }
    })
    .await
    .unwrap_or(crate::ocr::DateVerificationResult {
        extracted_date: None,
        status: DateStatus::Undetected,
        difference_hours: None,
    });

    match date_result.status {
        DateStatus::StaleDate => {
            // Delete the staged file — we're rejecting the upload
            let _ = tokio::fs::remove_file(&target_path).await;
            let date_label = date_result
                .extracted_date
                .map(|d| d.format("%d %b %Y").to_string())
                .unwrap_or_else(|| "unknown date".to_string());
            tracing::warn!(
                screenshot_ref = %screenshot_ref,
                date = %date_label,
                diff_hours = ?date_result.difference_hours,
                "Stage-1 date gate rejected screenshot: stale transaction date"
            );
            return Ok(HttpResponse::BadRequest().json(serde_json::json!({
                "quality_passed": false,
                "reasons": [format!(
                    "Screenshot shows a payment dated {}. Only payments made within the last 48 hours are accepted. Please upload your most recent payment receipt.",
                    date_label
                )]
            })));
        }
        DateStatus::FutureDate => {
            let _ = tokio::fs::remove_file(&target_path).await;
            let date_label = date_result
                .extracted_date
                .map(|d| d.format("%d %b %Y").to_string())
                .unwrap_or_else(|| "a future date".to_string());
            tracing::warn!(
                screenshot_ref = %screenshot_ref,
                date = %date_label,
                diff_hours = ?date_result.difference_hours,
                "Stage-1 date gate rejected screenshot: transaction date is in the future"
            );
            return Ok(HttpResponse::BadRequest().json(serde_json::json!({
                "quality_passed": false,
                "reasons": [format!(
                    "Screenshot shows a payment dated {}, which is in the future. Please upload an authentic payment receipt.",
                    date_label
                )]
            })));
        }
        DateStatus::Verified | DateStatus::Undetected => {
            // Accepted — continue to success response
        }
    }

    Ok(HttpResponse::Ok().json(serde_json::json!({
        "screenshot_ref": screenshot_ref,
        "quality_passed": true,
        "checks": quality_result.to_checks()
    })))
}
