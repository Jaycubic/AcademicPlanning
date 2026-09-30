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
use crate::ocr::{run_ocr_pipeline, verify_transaction_date, DateStatus, OcrOutcome};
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

    // ── Phase 7 & Immediate Synchronous OCR Worker Gate ─────────────────────
    // Run full OCR pipeline synchronously on the staged screenshot.
    // Verifies:
    //   1. Payment Date: Reject immediately if older than 48 hours or in the future.
    //   2. Duplicate UTR: Reject immediately if the screenshot's UTR was already used.
    let staged_path_str = target_path.to_string_lossy().to_string();
    let submission_time = Utc::now();
    let outcome = tokio::task::spawn_blocking(move || {
        run_ocr_pipeline(&staged_path_str)
    })
    .await
    .unwrap_or(OcrOutcome::PipelineError {
        message: "Worker task join error".into(),
    });

    let raw_text = match &outcome {
        OcrOutcome::Extracted { raw_text, .. } => raw_text.as_str(),
        OcrOutcome::NotFound { raw_text } => raw_text.as_str(),
        OcrOutcome::PipelineError { .. } => "",
    };

    // 1. Transaction Date Verification (Reject old or future receipts)
    if !raw_text.is_empty() {
        let max_age = state.config.max_payment_age_hours;
        let date_result = verify_transaction_date(raw_text, submission_time, max_age);

        tracing::info!(
            screenshot_ref = %screenshot_ref,
            date = ?date_result.extracted_date,
            time = ?date_result.extracted_time,
            diff_hours = ?date_result.difference_hours,
            max_age_hours = max_age,
            status = ?date_result.status,
            "Upload screenshot gate: transaction date evaluated"
        );

        match date_result.status {
            DateStatus::StaleDate => {
                let _ = tokio::fs::remove_file(&target_path).await;
                let date_label = date_result
                    .extracted_date
                    .map(|d| d.format("%d %b %Y").to_string())
                    .unwrap_or_else(|| "an older date".to_string());
                let hours_str = date_result
                    .difference_hours
                    .map(|h| format!(" ({:.1} hours old)", h))
                    .unwrap_or_default();
                tracing::warn!(
                    screenshot_ref = %screenshot_ref,
                    date = %date_label,
                    diff_hours = ?date_result.difference_hours,
                    "Synchronous date gate rejected screenshot: stale transaction date (> {}h)",
                    max_age
                );
                return Ok(HttpResponse::BadRequest().json(serde_json::json!({
                    "quality_passed": false,
                    "reasons": [format!(
                        "Screenshot shows an old payment dated {}{}. Only payments made within the last {} hours are accepted. Submissions with old receipts are rejected. Please upload your recent payment receipt.",
                        date_label, hours_str, max_age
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
                    "Synchronous date gate rejected screenshot: future transaction date"
                );
                return Ok(HttpResponse::BadRequest().json(serde_json::json!({
                    "quality_passed": false,
                    "reasons": [format!(
                        "Screenshot shows a payment dated {}, which is in the future. Please upload an authentic payment receipt.",
                        date_label
                    )]
                })));
            }
            DateStatus::Verified => {
                tracing::info!(
                    screenshot_ref = %screenshot_ref,
                    date = ?date_result.extracted_date,
                    diff_hours = ?date_result.difference_hours,
                    "Screenshot passed transaction date gate: VERIFIED (<= {}h)",
                    max_age
                );
            }
            DateStatus::Undetected => {
                tracing::warn!(
                    screenshot_ref = %screenshot_ref,
                    "Screenshot transaction date could not be detected from OCR — passing to manual review"
                );
            }
        }
    }

    // 2. Duplicate UTR Verification (Check if same screenshot / UTR used twice)
    if let OcrOutcome::Extracted { ref utr, .. } = outcome {
        let is_dup: bool = sqlx::query_scalar(
            r#"
            SELECT EXISTS(
                SELECT 1 FROM app.sports_masterclass_registrations WHERE transaction_id = $1
                UNION ALL
                SELECT 1 FROM app.sports_masterclass_payment_processing 
                WHERE extracted_utr = $1 AND ocr_status IN ('COMPLETED', 'DUPLICATE_FLAGGED')
            )
            "#,
        )
        .bind(utr)
        .fetch_one(&state.db)
        .await
        .unwrap_or(false);

        if is_dup {
            let _ = tokio::fs::remove_file(&target_path).await;
            tracing::warn!(
                screenshot_ref = %screenshot_ref,
                utr = %utr,
                "Synchronous UTR gate rejected screenshot: duplicate UTR detected"
            );
            return Ok(HttpResponse::BadRequest().json(serde_json::json!({
                "quality_passed": false,
                "reasons": [format!(
                    "Duplicate payment detected: UTR {} has already been used for another registration. The same screenshot cannot be used twice.",
                    utr
                )]
            })));
        }
    }

    Ok(HttpResponse::Ok().json(serde_json::json!({
        "screenshot_ref": screenshot_ref,
        "quality_passed": true,
        "checks": quality_result.to_checks()
    })))
}
