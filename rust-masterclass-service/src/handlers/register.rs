// rust-masterclass-service/src/handlers/register.rs
// POST /api/masterclass/register
// Phase 3: Accepts screenshot_ref instead of transaction_id.
// Validates the staged screenshot exists, inserts the registration with
// transaction_id = NULL and payment_screenshot_path, moves the file from
// staging to permanent storage, then inserts the payment_processing row
// (both pipelines PENDING). Returns 201 immediately — no OCR, no Drive in path.

use actix_web::{web, HttpResponse};
use chrono::{DateTime, Utc};
use rand::seq::SliceRandom;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use crate::handlers::AppState;
use crate::models::errors::ServiceError;
use crate::models::qr::{ActiveQrResponse, QrCodeRow};

#[derive(Debug, Deserialize)]
pub struct RegisterStudentRequest {
    pub stu_num: String,
    pub event_uid: String,
    pub boosted_sport_course: String,
    pub screenshot_ref: String,
    pub qr_code_id: i32,
}

#[derive(Debug, Serialize)]
pub struct RegistrationCreatedResponse {
    pub id: i32,
    pub event_uid: String,
    pub stu_num: String,
    pub student_name: String,
    pub batch: String,
    pub boosted_sport_course: String,
    pub qr_account_name: Option<String>,
    pub fee_charged: Option<f64>,
    pub is_emergency_registration: bool,
    pub submitted_at: String,
}

#[derive(Debug, sqlx::FromRow)]
struct SettingsCheckRow {
    pub opens_at: DateTime<Utc>,
    pub closes_at: DateTime<Utc>,
    pub regular_fee_str: String,
    pub emergency_fee_str: String,
    pub emergency_override_active: bool,
}

#[derive(Debug, sqlx::FromRow)]
struct EventStatusRow {
    pub status: String,
}

#[derive(Debug, sqlx::FromRow)]
struct RegCourseRow {
    pub sports_course: String,
    pub student_name: String,
    pub add_drop_date: Option<String>,
}

#[derive(Debug, sqlx::FromRow)]
struct StudentNameBatchRow {
    pub first_name: Option<String>,
    pub last_name: Option<String>,
    pub student_batch: Option<String>,
}

#[derive(Debug, sqlx::FromRow)]
struct AttRow {
    pub attendance: String,
}

#[derive(Debug, sqlx::FromRow)]
struct InsertedRegRow {
    pub id: i32,
    pub event_uid: String,
    pub stu_num: String,
    pub student_name: String,
    pub batch: Option<String>,
    pub boosted_sport_course: String,
    pub qr_account_name: Option<String>,
    pub is_emergency_registration: bool,
    pub fee_charged_str: Option<String>,
    pub submitted_at: DateTime<Utc>,
}

pub async fn register_student(
    state: web::Data<AppState>,
    body: web::Json<RegisterStudentRequest>,
) -> Result<HttpResponse, ServiceError> {
    let stu_num = body.stu_num.trim();
    let event_uid = body.event_uid.trim();
    let boosted_sport_course = body.boosted_sport_course.trim();
    let screenshot_ref = body.screenshot_ref.trim();
    let qr_code_id = body.qr_code_id;

    if stu_num.is_empty() || event_uid.is_empty() || boosted_sport_course.is_empty() {
        return Err(ServiceError::BadRequest("stu_num, event_uid, and boosted_sport_course are required.".into()));
    }
    if screenshot_ref.is_empty() {
        return Err(ServiceError::BadRequest("screenshot_ref is required — please upload your payment screenshot first.".into()));
    }

    // Sanitize screenshot_ref: reject path traversal attempts
    if screenshot_ref.contains('/') || screenshot_ref.contains('\\') || screenshot_ref.contains("..") {
        return Err(ServiceError::BadRequest("Invalid screenshot reference.".into()));
    }

    // 1. Re-check registration window & emergency override
    let settings = sqlx::query_as::<_, SettingsCheckRow>(
        r#"
        SELECT
            opens_at,
            closes_at,
            regular_fee::text AS regular_fee_str,
            emergency_fee::text AS emergency_fee_str,
            emergency_override_active
        FROM app.sports_masterclass_registration_settings
        WHERE id = 1
        "#
    )
    .fetch_optional(&state.db)
    .await
    .map_err(|e| ServiceError::Internal(format!("Failed to check registration settings: {}", e)))?;

    let (is_open, is_emergency, fee_str) = match settings {
        Some(s) => {
            let now = Utc::now();
            let in_window = now >= s.opens_at && now <= s.closes_at;
            let open = s.emergency_override_active || in_window;
            let fee = if s.emergency_override_active {
                s.emergency_fee_str
            } else {
                s.regular_fee_str
            };
            (open, s.emergency_override_active, fee)
        }
        None => (false, false, "200.00".into()),
    };

    if !is_open {
        return Err(ServiceError::Closed("Registration is currently closed.".into()));
    }

    // 2. Verify event exists and is ACTIVE
    let event_check = sqlx::query_as::<_, EventStatusRow>(
        r#"
        SELECT status
        FROM app.sports_masterclass_events
        WHERE event_uid = $1
        "#
    )
    .bind(event_uid)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| ServiceError::Internal(format!("DB error verifying event: {}", e)))?;

    match event_check {
        Some(ev) if ev.status == "ACTIVE" => {}
        Some(_) => return Err(ServiceError::BadRequest("The selected MasterClass event is no longer active.".into())),
        None => return Err(ServiceError::NotFound("MasterClass event not found.".into())),
    }

    // 3. Check for duplicate registration by same student for this event
    let existing_reg = sqlx::query_scalar::<_, i32>(
        r#"
        SELECT 1
        FROM app.sports_masterclass_registrations
        WHERE stu_num = $1 AND event_uid = $2
        LIMIT 1
        "#
    )
    .bind(stu_num)
    .bind(event_uid)
    .fetch_optional(&state.db)
    .await
    .unwrap_or(None);

    if existing_reg.is_some() {
        return Err(ServiceError::Conflict("You are already registered for this MasterClass event.".into()));
    }

    // 4. Resolve screenshot_ref to staging path and verify it exists
    let staging_dir = std::path::Path::new(&state.config.screenshot_staging_dir);
    let staged_path: PathBuf = staging_dir.join(screenshot_ref);

    if !staged_path.exists() {
        return Err(ServiceError::BadRequest(
            "Your screenshot session expired — please upload your payment screenshot again.".into()
        ));
    }

    // 5. Validate qr_code_id still active; if stale, trigger QR_STALE flow
    let qr_row = sqlx::query_as::<_, QrCodeRow>(
        r#"
        SELECT id, label, account_holder_name, upi_vpa, image_path, is_active
        FROM app.sports_masterclass_qr_codes
        WHERE id = $1
        "#
    )
    .bind(qr_code_id)
    .fetch_optional(&state.db)
    .await
    .unwrap_or(None);

    let active_qr_row = match qr_row {
        Some(qr) if qr.is_active => qr,
        _ => {
            let active_qrs = sqlx::query_as::<_, QrCodeRow>(
                r#"
                SELECT id, label, account_holder_name, upi_vpa, image_path, is_active
                FROM app.sports_masterclass_qr_codes
                WHERE is_active = true
                "#
            )
            .fetch_all(&state.db)
            .await
            .unwrap_or_default();

            if let Some(fresh_qr) = active_qrs.choose(&mut rand::thread_rng()) {
                let img_url = if fresh_qr.image_path.starts_with('/') || fresh_qr.image_path.starts_with("http") {
                    fresh_qr.image_path.clone()
                } else {
                    format!("/masterclass-qr/{}", fresh_qr.image_path)
                };
                return Err(ServiceError::StaleQr(ActiveQrResponse {
                    id: fresh_qr.id,
                    account_holder_name: fresh_qr.account_holder_name.clone(),
                    upi_vpa: fresh_qr.upi_vpa.clone(),
                    image_url: img_url,
                }));
            } else {
                return Err(ServiceError::BadRequest("No active payment QR codes configured.".into()));
            }
        }
    };

    // 6. Snapshot student info and courses
    let student_courses = sqlx::query_as::<_, RegCourseRow>(
        r#"
        SELECT sports_course, student_name, add_drop_date
        FROM app.sports_registered_students
        WHERE stu_num = $1
        "#
    )
    .bind(stu_num)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let active_courses: Vec<String> = student_courses
        .iter()
        .filter(|r| {
            if let Some(ref d) = r.add_drop_date {
                !d.to_uppercase().contains("DROPPED")
            } else {
                true
            }
        })
        .map(|r| r.sports_course.clone())
        .collect();

    let sport_course_1 = active_courses.get(0).cloned();
    let sport_course_2 = active_courses.get(1).cloned();
    let sport_course_3 = active_courses.get(2).cloned();

    let master_row = sqlx::query_as::<_, StudentNameBatchRow>(
        r#"
        SELECT first_name, last_name, student_batch
        FROM app.student_master
        WHERE cvue_studentno = $1
        LIMIT 1
        "#
    )
    .bind(stu_num)
    .fetch_optional(&state.db)
    .await
    .unwrap_or(None);

    let (student_name, batch) = match master_row {
        Some(m) => {
            let full_name = format!(
                "{} {}",
                m.first_name.unwrap_or_default().trim(),
                m.last_name.unwrap_or_default().trim()
            )
            .trim()
            .to_string();
            let name = if full_name.is_empty() {
                student_courses.first().map(|r| r.student_name.clone()).unwrap_or_else(|| "Student".into())
            } else {
                full_name
            };
            (name, m.student_batch)
        }
        None => {
            let name = student_courses.first().map(|r| r.student_name.clone()).unwrap_or_else(|| "Student".into());
            (name, None)
        }
    };

    let att_rows = sqlx::query_as::<_, AttRow>(
        r#"
        SELECT attendance
        FROM app.sports_attendance
        WHERE stu_num = $1 AND sports_course = $2
        "#
    )
    .bind(stu_num)
    .bind(boosted_sport_course)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let total = att_rows.len();
    let present = att_rows.iter().filter(|a| a.attendance == "P").count();
    let pre_att_pct = if total > 0 {
        Some(((present as f64 / total as f64) * 1000.0).round() / 10.0)
    } else {
        Some(0.0)
    };

    let fee_num: f64 = fee_str.parse().unwrap_or(200.0);

    // Derive extension from staged filename for the permanent filename
    let ext = std::path::Path::new(screenshot_ref)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("jpg")
        .to_string();

    // Temporary sentinel path used pre-insert; updated to the real permanent path after INSERT
    let temp_screenshot_path = format!("staging/{}", screenshot_ref);

    // 7. Insert registration row (transaction_id = NULL, payment_screenshot_path set after move)
    let inserted = sqlx::query_as::<_, InsertedRegRow>(
        r#"
        INSERT INTO app.sports_masterclass_registrations (
            event_uid,
            stu_num,
            student_name,
            batch,
            sport_course_1,
            sport_course_2,
            sport_course_3,
            boosted_sport_course,
            pre_registration_attendance_pct,
            transaction_id,
            qr_code_id,
            qr_account_name,
            is_emergency_registration,
            fee_charged,
            submitted_at,
            payment_screenshot_path
        ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9, NULL, $10, $11, $12, $13, CURRENT_TIMESTAMP, $14
        )
        RETURNING
            id,
            event_uid,
            stu_num,
            student_name,
            batch,
            boosted_sport_course,
            qr_account_name,
            is_emergency_registration,
            fee_charged::text AS fee_charged_str,
            submitted_at
        "#
    )
    .bind(event_uid)
    .bind(stu_num)
    .bind(&student_name)
    .bind(&batch)
    .bind(sport_course_1)
    .bind(sport_course_2)
    .bind(sport_course_3)
    .bind(boosted_sport_course)
    .bind(pre_att_pct)
    .bind(active_qr_row.id)
    .bind(&active_qr_row.account_holder_name)
    .bind(is_emergency)
    .bind(fee_num)
    .bind(&temp_screenshot_path)
    .fetch_one(&state.db)
    .await
    .map_err(|e| {
        tracing::error!("Error inserting registration row: {}", e);
        if e.to_string().contains("uq_masterclass_reg_student_event") {
            ServiceError::Conflict("You are already registered for this MasterClass event.".into())
        } else {
            ServiceError::Internal(format!("Failed to save registration: {}", e))
        }
    })?;

    let registration_id = inserted.id;

    // 8. Move staged screenshot to permanent storage, rename to registration_id
    let permanent_dir = std::path::Path::new(&state.config.screenshot_permanent_dir);
    if let Err(e) = tokio::fs::create_dir_all(permanent_dir).await {
        tracing::error!(error = %e, "Failed to create permanent screenshot directory");
        // Don't fail the registration — log and continue; file stays in staging
    }

    let permanent_filename = format!("{}.{}", registration_id, ext);
    let permanent_path_full = permanent_dir.join(&permanent_filename);
    let permanent_path_stored = format!("permanent/{}", permanent_filename);

    let move_result = tokio::fs::rename(&staged_path, &permanent_path_full).await;

    if let Err(e) = move_result {
        tracing::error!(
            error = %e,
            from = ?staged_path,
            to = ?permanent_path_full,
            "Failed to move screenshot from staging to permanent"
        );
        // Don't fail — log it; the processing row will still have the staging path as fallback
    }

    // Determine the actual stored path (permanent if move succeeded, staging path otherwise)
    let stored_screenshot_path = if permanent_path_full.exists() {
        permanent_path_stored.clone()
    } else {
        format!("staging/{}", screenshot_ref)
    };

    // Update the registration row with the correct permanent path
    let _ = sqlx::query(
        r#"UPDATE app.sports_masterclass_registrations SET payment_screenshot_path = $1 WHERE id = $2"#
    )
    .bind(&stored_screenshot_path)
    .bind(registration_id)
    .execute(&state.db)
    .await;

    // Get file size from permanent path (best-effort; 0 if unavailable)
    let file_size_bytes: i64 = tokio::fs::metadata(&permanent_path_full)
        .await
        .map(|m| m.len() as i64)
        .unwrap_or(0);

    // 9. Insert payment_processing row — both pipelines start PENDING
    let _ = sqlx::query(
        r#"
        INSERT INTO app.sports_masterclass_payment_processing (
            registration_id,
            screenshot_path,
            screenshot_original_filename,
            file_size_bytes,
            quality_passed,
            quality_checked_at,
            ocr_status,
            drive_upload_status
        ) VALUES (
            $1, $2, $3, $4, true, CURRENT_TIMESTAMP, 'PENDING', 'PENDING'
        )
        ON CONFLICT (registration_id) DO NOTHING
        "#
    )
    .bind(registration_id)
    .bind(&stored_screenshot_path)
    .bind(screenshot_ref)
    .bind(file_size_bytes as i32)
    .execute(&state.db)
    .await
    .map_err(|e| {
        tracing::error!(registration_id, error = %e, "Failed to insert payment_processing row");
    });

    tracing::info!(
        registration_id,
        stu_num,
        event_uid,
        screenshot_ref,
        stored_path = %stored_screenshot_path,
        "Registration created successfully with screenshot; OCR will run inline-async"
    );

    // 10. Fire-and-forget inline OCR — spawned as a tokio task so the HTTP response
    //     returns immediately. The semaphore on AppState bounds parallelism: if 5
    //     students submit at the same time, up to OCR_CONCURRENCY run in parallel and
    //     the rest queue automatically (they're all async tasks, no thread starvation).
    {
        let db = state.db.clone();
        let ocr_sem = state.ocr_semaphore.clone();
        let screenshot_path_for_ocr = stored_screenshot_path.clone();
        let reg_id = registration_id;

        tokio::spawn(async move {
            // Acquire semaphore permit — queues if all permits are taken
            let _permit = match ocr_sem.acquire().await {
                Ok(p) => p,
                Err(_) => {
                    tracing::error!(registration_id = reg_id, "OCR semaphore closed — skipping");
                    return;
                }
            };

            tracing::info!(registration_id = reg_id, "OCR: starting inline processing");

            // Mark as PROCESSING
            let _ = sqlx::query(
                "UPDATE app.sports_masterclass_payment_processing \
                 SET ocr_status = 'PROCESSING' WHERE registration_id = $1"
            )
            .bind(reg_id)
            .execute(&db)
            .await;

            // Run OCR in blocking thread
            let path = screenshot_path_for_ocr.clone();
            let outcome = tokio::task::spawn_blocking(move || {
                crate::ocr::run_ocr_pipeline(&path)
            }).await;

            let outcome = match outcome {
                Ok(o) => o,
                Err(e) => {
                    tracing::error!(registration_id = reg_id, error = %e, "OCR: spawn_blocking panicked");
                    let _ = sqlx::query(
                        "UPDATE app.sports_masterclass_payment_processing \
                         SET ocr_status = 'PENDING', ocr_attempts = ocr_attempts + 1, \
                         ocr_last_error = $1 WHERE registration_id = $2"
                    )
                    .bind(format!("spawn_blocking panic: {}", e))
                    .bind(reg_id)
                    .execute(&db)
                    .await;
                    return;
                }
            };

            // Apply OCR outcome
            match outcome {
                crate::ocr::OcrOutcome::Extracted { utr, confidence, matched_label, raw_text } => {
                    // Check duplicate UTR
                    let is_dup: bool = sqlx::query_scalar(
                        "SELECT EXISTS(SELECT 1 FROM app.sports_masterclass_registrations \
                         WHERE transaction_id = $1 AND id <> $2)"
                    )
                    .bind(&utr)
                    .bind(reg_id)
                    .fetch_one(&db)
                    .await
                    .unwrap_or(false);

                    if is_dup {
                        tracing::warn!(registration_id = reg_id, utr, "OCR: duplicate UTR — flagging");
                        let _ = sqlx::query(
                            "UPDATE app.sports_masterclass_payment_processing \
                             SET ocr_status = 'DUPLICATE_FLAGGED', extracted_utr = $1, \
                             ocr_confidence = $2, ocr_raw_text = $3, ocr_matched_label = $4, \
                             ocr_completed_at = NOW() WHERE registration_id = $5"
                        )
                        .bind(&utr).bind(&confidence).bind(&raw_text).bind(&matched_label).bind(reg_id)
                        .execute(&db).await;
                    } else {
                        tracing::info!(registration_id = reg_id, utr, confidence, "OCR: extracted UTR");
                        let _ = sqlx::query(
                            "UPDATE app.sports_masterclass_payment_processing \
                             SET ocr_status = 'COMPLETED', extracted_utr = $1, \
                             ocr_confidence = $2, ocr_raw_text = $3, ocr_matched_label = $4, \
                             ocr_completed_at = NOW() WHERE registration_id = $5"
                        )
                        .bind(&utr).bind(&confidence).bind(&raw_text).bind(&matched_label).bind(reg_id)
                        .execute(&db).await;

                        let _ = sqlx::query(
                            "UPDATE app.sports_masterclass_registrations \
                             SET transaction_id = $1 WHERE id = $2"
                        )
                        .bind(&utr).bind(reg_id)
                        .execute(&db).await;
                    }
                }
                crate::ocr::OcrOutcome::NotFound { raw_text } => {
                    tracing::info!(registration_id = reg_id, "OCR: no UTR found — marking FAILED");
                    let _ = sqlx::query(
                        "UPDATE app.sports_masterclass_payment_processing \
                         SET ocr_status = 'FAILED', ocr_raw_text = $1, \
                         ocr_last_error = 'No unambiguous UTR found in the image.', \
                         ocr_completed_at = NOW() WHERE registration_id = $2"
                    )
                    .bind(&raw_text).bind(reg_id)
                    .execute(&db).await;
                }
                crate::ocr::OcrOutcome::PipelineError { message } => {
                    tracing::warn!(registration_id = reg_id, error = %message, "OCR: pipeline error");
                    let _ = sqlx::query(
                        "UPDATE app.sports_masterclass_payment_processing \
                         SET ocr_status = 'PENDING', ocr_attempts = ocr_attempts + 1, \
                         ocr_last_error = $1 WHERE registration_id = $2"
                    )
                    .bind(&message).bind(reg_id)
                    .execute(&db).await;
                }
            }

            tracing::info!(registration_id = reg_id, "OCR: inline processing complete");
        });
    }

    Ok(HttpResponse::Created().json(RegistrationCreatedResponse {
        id: inserted.id,
        event_uid: inserted.event_uid,
        stu_num: inserted.stu_num,
        student_name: inserted.student_name,
        batch: inserted.batch.unwrap_or_default(),
        boosted_sport_course: inserted.boosted_sport_course,
        qr_account_name: inserted.qr_account_name,
        fee_charged: inserted.fee_charged_str.and_then(|s| s.parse().ok()),
        is_emergency_registration: inserted.is_emergency_registration,
        submitted_at: inserted.submitted_at.to_rfc3339(),
    }))
}
