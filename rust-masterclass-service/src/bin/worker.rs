// rust-masterclass-service/src/bin/worker.rs
// Phase 4 — High-speed Background OCR Worker (`rust-masterclass-worker`).
//
// Dedicated to OCR processing:
//   • Reads PENDING rows from sports_masterclass_payment_processing
//   • Runs Tesseract OCR pipeline & extracts 12-digit UTR
//   • Checks duplicate UTRs and updates registration and processing tables
//
// Google Drive uploads are decoupled into `rust-masterclass-drive-worker` so
// OCR and student verification happen immediately without any network or OAuth delays.

use rust_masterclass_service::{config::Config, db, ocr};
use chrono::Utc;

use sqlx::PgPool;
use std::sync::Arc;
use std::time::Duration;

#[derive(sqlx::FromRow, Debug)]
struct OcrJob {
    registration_id: i64,
    screenshot_path: String,
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    // Logging
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::from_default_env()
                .add_directive("rust_masterclass_worker=info".parse()?)
                .add_directive("rust_masterclass_service=info".parse()?),
        )
        .init();

    tracing::info!("rust-masterclass-worker starting up (fast OCR processing queue)");

    let cfg = Config::from_env()?;
    let pool = db::create_pool(&cfg.database_url, cfg.db_pool_max).await?;
    let cfg = Arc::new(cfg);

    ocr_loop(pool, cfg).await;

    Ok(())
}

async fn ocr_loop(pool: PgPool, cfg: Arc<Config>) {
    let max_attempts = cfg.ocr_max_attempts;
    let max_age_hours = cfg.max_payment_age_hours;
    let poll_interval = Duration::from_secs(cfg.ocr_poll_interval_secs);

    tracing::info!(
        max_attempts,
        max_age_hours,
        poll_interval_secs = cfg.ocr_poll_interval_secs,
        "OCR queue worker started"
    );

    loop {
        // Recover any jobs stuck in PROCESSING for > 5 minutes (crash recovery)
        let _ = recover_stuck_jobs(&pool).await;

        match poll_ocr_batch(&pool, max_attempts).await {
            Ok(jobs) if jobs.is_empty() => {
                tracing::debug!("OCR: no PENDING rows — sleeping");
            }
            Ok(jobs) => {
                tracing::info!(count = jobs.len(), "OCR: processing batch");
                for job in jobs {
                    if let Err(e) = process_one_ocr_job(&pool, &job, max_age_hours).await {
                        tracing::error!(
                            registration_id = job.registration_id,
                            error = %e,
                            "OCR: failed to apply outcome — will retry next poll"
                        );
                    }
                }
            }
            Err(e) => {
                tracing::error!(error = %e, "OCR: DB poll failed — sleeping before retry");
            }
        }
        tokio::time::sleep(poll_interval).await;
    }
}

/// Reset any jobs stuck in PROCESSING for more than 5 minutes back to PENDING.
async fn recover_stuck_jobs(pool: &PgPool) -> anyhow::Result<()> {
    let recovered = sqlx::query(
        r#"
        UPDATE app.sports_masterclass_payment_processing
        SET ocr_status = 'PENDING',
            ocr_last_error = 'Recovered from stuck PROCESSING state'
        WHERE ocr_status = 'PROCESSING'
          AND updated_at < NOW() - INTERVAL '5 minutes'
        "#,
    )
    .execute(pool)
    .await?;
    if recovered.rows_affected() > 0 {
        tracing::warn!(
            count = recovered.rows_affected(),
            "OCR: recovered stuck PROCESSING jobs back to PENDING"
        );
    }
    Ok(())
}

/// Fetch up to 10 PENDING OCR jobs, locking rows with SKIP LOCKED.
async fn poll_ocr_batch(pool: &PgPool, max_attempts: i32) -> anyhow::Result<Vec<OcrJob>> {
    let jobs = sqlx::query_as::<_, OcrJob>(
        r#"
        SELECT registration_id, screenshot_path
        FROM app.sports_masterclass_payment_processing
        WHERE ocr_status = 'PENDING' AND ocr_attempts < $1
        ORDER BY created_at ASC
        LIMIT 10
        FOR UPDATE SKIP LOCKED
        "#,
    )
    .bind(max_attempts)
    .fetch_all(pool)
    .await?;
    Ok(jobs)
}

/// Mark a single OCR job as PROCESSING, run the pipeline, apply the outcome.
async fn process_one_ocr_job(pool: &PgPool, job: &OcrJob, max_age_hours: i64) -> anyhow::Result<()> {
    let reg_id = job.registration_id;

    // Mark as PROCESSING so another worker instance won't race on it.
    sqlx::query(
        "UPDATE app.sports_masterclass_payment_processing \
         SET ocr_status = 'PROCESSING', updated_at = NOW() \
         WHERE registration_id = $1",
    )
    .bind(reg_id)
    .execute(pool)
    .await?;

    // Run OCR inside spawn_blocking — uses run_full_ocr_pipeline for mutually
    // exclusive UTR extraction and date verification (neither blocks the other).
    let screenshot_path = job.screenshot_path.clone();
    let submission_time = Utc::now();
    let processed = tokio::task::spawn_blocking(move || {
        ocr::run_full_ocr_pipeline(&screenshot_path, submission_time, max_age_hours)
    })
    .await?;

    apply_ocr_outcome(pool, reg_id, processed).await
}

/// Write back the OCR result — UTR and date are already independently extracted.
async fn apply_ocr_outcome(
    pool: &PgPool,
    registration_id: i64,
    processed: ocr::ProcessedOcr,
) -> anyhow::Result<()> {
    let date_result = processed.date_result;
    let outcome = processed.utr_outcome;

    let date_status_str = match date_result.status {
        ocr::DateStatus::Verified => "VERIFIED",
        ocr::DateStatus::StaleDate => "STALE_DATE",
        ocr::DateStatus::FutureDate => "FUTURE_DATE",
        ocr::DateStatus::Undetected => "UNDETECTED",
    };

    let diff_hours_str = date_result.difference_hours.map(|h| format!("{:.2}", h));

    match outcome {
        ocr::OcrOutcome::Extracted {
            utr,
            confidence,
            matched_label,
            raw_text,
        } => {
            // Check for duplicate UTR across other registrations.
            let is_duplicate: bool = sqlx::query_scalar(
                r#"
                SELECT EXISTS(
                    SELECT 1 FROM app.sports_masterclass_registrations
                    WHERE transaction_id = $1 AND id <> $2
                )
                "#,
            )
            .bind(&utr)
            .bind(registration_id)
            .fetch_one(pool)
            .await?;

            if is_duplicate {
                tracing::warn!(
                    registration_id,
                    utr,
                    "OCR: duplicate UTR detected — flagging row"
                );
                sqlx::query(
                    r#"
                    UPDATE app.sports_masterclass_payment_processing
                    SET ocr_status               = 'DUPLICATE_FLAGGED',
                        extracted_utr            = $1,
                        ocr_confidence           = $2,
                        ocr_raw_text             = $3,
                        ocr_matched_label        = $4,
                        ocr_completed_at         = NOW(),
                        ocr_extracted_date       = $5,
                        date_verification_status = $6,
                        date_difference_hours    = ($7::text)::numeric
                    WHERE registration_id = $8
                    "#,
                )
                .bind(&utr)
                .bind(&confidence)
                .bind(&raw_text)
                .bind(&matched_label)
                .bind(date_result.extracted_date)
                .bind(date_status_str)
                .bind(diff_hours_str.as_deref())
                .bind(registration_id)
                .execute(pool)
                .await?;
            } else {
                tracing::info!(registration_id, utr, confidence, "OCR: writing UTR back");
                // Write to payment_processing table
                sqlx::query(
                    r#"
                    UPDATE app.sports_masterclass_payment_processing
                    SET ocr_status               = 'COMPLETED',
                        extracted_utr            = $1,
                        ocr_confidence           = $2,
                        ocr_raw_text             = $3,
                        ocr_matched_label        = $4,
                        ocr_completed_at         = NOW(),
                        ocr_extracted_date       = $5,
                        date_verification_status = $6,
                        date_difference_hours    = ($7::text)::numeric
                    WHERE registration_id = $8
                    "#,
                )
                .bind(&utr)
                .bind(&confidence)
                .bind(&raw_text)
                .bind(&matched_label)
                .bind(date_result.extracted_date)
                .bind(date_status_str)
                .bind(diff_hours_str.as_deref())
                .bind(registration_id)
                .execute(pool)
                .await?;

                // Write extracted UTR back onto the registration row.
                sqlx::query(
                    "UPDATE app.sports_masterclass_registrations \
                     SET transaction_id = $1 WHERE id = $2",
                )
                .bind(&utr)
                .bind(registration_id)
                .execute(pool)
                .await?;
            }
        }

        ocr::OcrOutcome::NotFound { raw_text } => {
            tracing::info!(registration_id, "OCR: no UTR found — marking FAILED (not a student error)");
            sqlx::query(
                r#"
                UPDATE app.sports_masterclass_payment_processing
                SET ocr_status               = 'FAILED',
                    ocr_raw_text             = $1,
                    ocr_last_error           = 'No unambiguous UTR found in the image.',
                    ocr_completed_at         = NOW(),
                    ocr_extracted_date       = $2,
                    date_verification_status = $3,
                    date_difference_hours    = ($4::text)::numeric
                WHERE registration_id = $5
                "#,
            )
            .bind(&raw_text)
            .bind(date_result.extracted_date)
            .bind(date_status_str)
            .bind(diff_hours_str.as_deref())
            .bind(registration_id)
            .execute(pool)
            .await?;
        }

        ocr::OcrOutcome::PipelineError { message } => {
            tracing::warn!(registration_id, error = %message, "OCR: pipeline error — will retry");
            sqlx::query(
                r#"
                UPDATE app.sports_masterclass_payment_processing
                SET ocr_status     = 'PENDING',
                    ocr_attempts   = ocr_attempts + 1,
                    ocr_last_error = $1
                WHERE registration_id = $2
                "#,
            )
            .bind(&message)
            .bind(registration_id)
            .execute(pool)
            .await?;
        }
    }
    Ok(())
}
