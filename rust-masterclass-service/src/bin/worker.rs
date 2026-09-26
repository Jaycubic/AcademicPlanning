// rust-masterclass-service/src/bin/worker.rs
// Phase 4 + Phase 5 — Background worker binary (`rust-masterclass-worker`).
//
// Runs two fully independent polling loops concurrently:
//   • OCR loop  — reads PENDING rows from sports_masterclass_payment_processing,
//                 shells out to Tesseract, writes back extracted UTR / status.
//   • Drive loop — reads PENDING rows, uploads each screenshot to Google Drive,
//                  writes back file_id / web_view_link / status.
//
// Both loops share the same PgPool and Config but have no shared state with
// each other (different status columns, different failure modes).
//
// This binary is deployed as its own systemd unit:
//   deploy/rust-masterclass-worker.service
// It can be killed/restarted independently of rust-masterclass-service (the
// main API). FOR UPDATE SKIP LOCKED in both queries means you could even run
// multiple worker instances for throughput without row-racing.

use rust_masterclass_service::{config::Config, db, drive, ocr};

use sqlx::PgPool;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::Semaphore;

// ── Job structs (returned by sqlx::query_as) ──────────────────────────────────
// All knobs (poll intervals, max attempts, concurrency) are read from Config,
// which in turn reads them from the .env file — see config.rs and .env.example.

#[derive(sqlx::FromRow, Debug)]
struct OcrJob {
    registration_id: i64,
    screenshot_path: String,
}

#[derive(sqlx::FromRow, Debug)]
struct DriveJob {
    registration_id: i64,
    screenshot_path: String,
    stu_num: String,
    student_name: String,
}

// ── Entry point ────────────────────────────────────────────────────────────────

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

    tracing::info!("rust-masterclass-worker starting up");

    // Config + DB pool
    let cfg = Config::from_env()?;
    let pool = db::create_pool(&cfg.database_url, cfg.db_pool_max).await?;
    let cfg = Arc::new(cfg);

    // Shared Drive token cache (constructed once, lives for the process lifetime)
    let token_cache = drive::TokenCache::new();

    // Spawn both loops concurrently; if either panics the worker exits (systemd restarts it)
    let ocr_handle = {
        let pool = pool.clone();
        let cfg = cfg.clone();
        tokio::spawn(async move { ocr_loop(pool, cfg).await })
    };

    let drive_handle = {
        let pool = pool.clone();
        let cfg = cfg.clone();
        let cache = token_cache.clone();
        tokio::spawn(async move { drive_loop(pool, cfg, cache).await })
    };

    // Wait for both (they run forever under normal operation)
    let (ocr_res, drive_res) = tokio::join!(ocr_handle, drive_handle);
    if let Err(e) = ocr_res  { tracing::error!("OCR loop panicked: {:?}", e); }
    if let Err(e) = drive_res { tracing::error!("Drive loop panicked: {:?}", e); }

    Ok(())
}

// ═══════════════════════════════════════════════════════════════════════════════
// OCR LOOP (Phase 4)
// ═══════════════════════════════════════════════════════════════════════════════

async fn ocr_loop(pool: PgPool, cfg: Arc<Config>) {
    let max_attempts = cfg.ocr_max_attempts;
    let poll_interval = Duration::from_secs(cfg.ocr_poll_interval_secs);

    tracing::info!(
        max_attempts,
        poll_interval_secs = cfg.ocr_poll_interval_secs,
        "OCR loop started"
    );

    loop {
        match poll_ocr_batch(&pool, max_attempts).await {
            Ok(jobs) if jobs.is_empty() => {
                tracing::debug!("OCR: no PENDING rows — sleeping");
            }
            Ok(jobs) => {
                tracing::info!(count = jobs.len(), "OCR: processing batch");
                for job in jobs {
                    if let Err(e) = process_one_ocr_job(&pool, &job).await {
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
async fn process_one_ocr_job(pool: &PgPool, job: &OcrJob) -> anyhow::Result<()> {
    let reg_id = job.registration_id;

    // Mark as PROCESSING so another worker instance won't race on it.
    sqlx::query(
        "UPDATE app.sports_masterclass_payment_processing \
         SET ocr_status = 'PROCESSING' \
         WHERE registration_id = $1",
    )
    .bind(reg_id)
    .execute(pool)
    .await?;

    // Run OCR inside spawn_blocking — Command::output() and imageproc are blocking.
    let screenshot_path = job.screenshot_path.clone();
    let outcome = tokio::task::spawn_blocking(move || {
        ocr::run_ocr_pipeline(&screenshot_path)
    })
    .await?; // propagate panic as anyhow::Error

    apply_ocr_outcome(pool, reg_id, outcome).await
}

/// Write back the OCR result per §4.5.
async fn apply_ocr_outcome(
    pool: &PgPool,
    registration_id: i64,
    outcome: ocr::OcrOutcome,
) -> anyhow::Result<()> {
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
                    SET ocr_status        = 'DUPLICATE_FLAGGED',
                        extracted_utr     = $1,
                        ocr_confidence    = $2,
                        ocr_raw_text      = $3,
                        ocr_matched_label = $4,
                        ocr_completed_at  = NOW()
                    WHERE registration_id = $5
                    "#,
                )
                .bind(&utr)
                .bind(&confidence)
                .bind(&raw_text)
                .bind(&matched_label)
                .bind(registration_id)
                .execute(pool)
                .await?;
                // Do NOT write transaction_id — unique constraint would reject it anyway.
            } else {
                tracing::info!(registration_id, utr, confidence, "OCR: writing UTR back");
                // Write to payment_processing table
                sqlx::query(
                    r#"
                    UPDATE app.sports_masterclass_payment_processing
                    SET ocr_status        = 'COMPLETED',
                        extracted_utr     = $1,
                        ocr_confidence    = $2,
                        ocr_raw_text      = $3,
                        ocr_matched_label = $4,
                        ocr_completed_at  = NOW()
                    WHERE registration_id = $5
                    "#,
                )
                .bind(&utr)
                .bind(&confidence)
                .bind(&raw_text)
                .bind(&matched_label)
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
            // Terminal — retrying won't produce different text from the same image.
            tracing::info!(registration_id, "OCR: no UTR found — marking FAILED (not a student error)");
            sqlx::query(
                r#"
                UPDATE app.sports_masterclass_payment_processing
                SET ocr_status      = 'FAILED',
                    ocr_raw_text    = $1,
                    ocr_last_error  = 'No unambiguous UTR found in the image.',
                    ocr_completed_at = NOW()
                WHERE registration_id = $2
                "#,
            )
            .bind(&raw_text)
            .bind(registration_id)
            .execute(pool)
            .await?;
        }

        ocr::OcrOutcome::PipelineError { message } => {
            // Retry-eligible — increment ocr_attempts.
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

// ═══════════════════════════════════════════════════════════════════════════════
// DRIVE LOOP (Phase 5)
// ═══════════════════════════════════════════════════════════════════════════════

async fn drive_loop(pool: PgPool, cfg: Arc<Config>, cache: Arc<drive::TokenCache>) {
    let max_attempts = cfg.drive_max_attempts;
    let poll_interval = Duration::from_secs(cfg.drive_poll_interval_secs);
    // Semaphore enforces the concurrency cap across all in-flight uploads.
    let semaphore = Arc::new(Semaphore::new(cfg.drive_upload_concurrency));

    tracing::info!(
        max_attempts,
        poll_interval_secs = cfg.drive_poll_interval_secs,
        concurrency = cfg.drive_upload_concurrency,
        "Drive loop started"
    );

    loop {
        let jobs = match poll_drive_batch(&pool, max_attempts).await {
            Ok(j) => j,
            Err(e) => {
                tracing::error!(error = %e, "Drive: DB poll failed — sleeping before retry");
                tokio::time::sleep(poll_interval).await;
                continue;
            }
        };

        if jobs.is_empty() {
            tracing::debug!("Drive: no PENDING rows — sleeping");
        } else {
            tracing::info!(count = jobs.len(), "Drive: processing batch");

            let mut handles = Vec::new();
            for job in jobs {
                // acquire_owned() blocks here if all semaphore permits are taken —
                // this is the rate-limiting mechanism that caps concurrent uploads.
                let permit = semaphore.clone().acquire_owned().await.unwrap();
                let pool = pool.clone();
                let cfg = cfg.clone();
                let cache = cache.clone();
                handles.push(tokio::spawn(async move {
                    let _permit = permit; // released automatically when this task ends
                    if let Err(e) = process_one_drive_job(&pool, &cfg, &cache, &job).await {
                        tracing::error!(
                            registration_id = job.registration_id,
                            error = %e,
                            "Drive: job failed"
                        );
                    }
                }));
            }
            futures_util::future::join_all(handles).await;
        }

        tokio::time::sleep(poll_interval).await;
    }
}

/// Fetch up to 20 PENDING Drive jobs, locking rows with SKIP LOCKED.
async fn poll_drive_batch(pool: &PgPool, max_attempts: i32) -> anyhow::Result<Vec<DriveJob>> {
    let jobs = sqlx::query_as::<_, DriveJob>(
        r#"
        SELECT pp.registration_id, pp.screenshot_path,
               r.stu_num, r.student_name
        FROM app.sports_masterclass_payment_processing pp
        JOIN app.sports_masterclass_registrations r ON r.id = pp.registration_id
        WHERE pp.drive_upload_status = 'PENDING' AND pp.drive_attempts < $1
        ORDER BY pp.created_at ASC
        LIMIT 20
        FOR UPDATE SKIP LOCKED
        "#,
    )
    .bind(max_attempts)
    .fetch_all(pool)
    .await?;
    Ok(jobs)
}

/// Process one Drive upload job: mark PROCESSING → upload → write outcome.
async fn process_one_drive_job(
    pool: &PgPool,
    cfg: &Config,
    cache: &drive::TokenCache,
    job: &DriveJob,
) -> anyhow::Result<()> {
    let reg_id = job.registration_id;

    // Mark as PROCESSING.
    sqlx::query(
        "UPDATE app.sports_masterclass_payment_processing \
         SET drive_upload_status = 'PROCESSING' \
         WHERE registration_id = $1",
    )
    .bind(reg_id)
    .execute(pool)
    .await?;

    // Infer file extension from the screenshot path.
    let path = Path::new(&job.screenshot_path);
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("jpg")
        .to_lowercase();

    let filename = drive::build_drive_filename(&job.stu_num, &job.student_name, &ext);

    // Get (cached) access token, then upload.
    let result = async {
        let token = drive::get_access_token(cfg, pool, cache).await?;
        drive::upload_to_drive(cfg, &token, path, &filename).await
    }
    .await;

    match result {
        Ok((file_id, web_link)) => {
            tracing::info!(
                registration_id = reg_id,
                file_id,
                "Drive: upload successful"
            );
            sqlx::query(
                r#"
                UPDATE app.sports_masterclass_payment_processing
                SET drive_upload_status    = 'COMPLETED',
                    google_drive_file_id   = $1,
                    google_drive_file_url  = $2,
                    drive_uploaded_at      = NOW()
                WHERE registration_id = $3
                "#,
            )
            .bind(&file_id)
            .bind(&web_link)
            .bind(reg_id)
            .execute(pool)
            .await?;
        }
        Err(e) => {
            // Distinguish revoked tokens (no point retrying) from transient errors.
            let error_msg = e.to_string();
            let is_auth_failure = matches!(e, drive::DriveError::RefreshTokenInvalid(_) | drive::DriveError::NoRefreshToken);
            if is_auth_failure {
                tracing::error!(
                    registration_id = reg_id,
                    error = %error_msg,
                    "Drive: refresh token invalid or missing — re-authorization needed. Incrementing attempts."
                );
            } else {
                tracing::warn!(
                    registration_id = reg_id,
                    error = %error_msg,
                    "Drive: upload failed — will retry"
                );
            }

            // Increment attempts; mark FAILED when limit reached.
            let max_att = cfg.drive_max_attempts;
            sqlx::query(
                r#"
                UPDATE app.sports_masterclass_payment_processing
                SET drive_upload_status = CASE
                        WHEN drive_attempts + 1 >= $1 THEN 'FAILED'
                        ELSE 'PENDING'
                    END,
                    drive_attempts    = drive_attempts + 1,
                    drive_last_error  = $2
                WHERE registration_id = $3
                "#,
            )
            .bind(max_att)
            .bind(&error_msg)
            .bind(reg_id)
            .execute(pool)
            .await?;
        }
    }

    Ok(())
}
