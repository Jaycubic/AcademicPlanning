// rust-masterclass-service/src/bin/drive_worker.rs
// Phase 5 — Dedicated Independent Google Drive Upload Worker (`rust-masterclass-drive-worker`).
//
// Completely decoupled from the primary registration and OCR processing queue.
// Runs its own independent polling loop at a relaxed pace to archive screenshots to Google Drive.
// Even if this process is stopped or Google credentials expire, the main registration and OCR
// services function at 100% speed.
//
// Usage:
//   cargo run --release --bin rust-masterclass-drive-worker

use rust_masterclass_service::{config::Config, db, drive, ocr::resolve_screenshot_path};

use chrono::Timelike;
use sqlx::PgPool;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::Semaphore;

#[derive(sqlx::FromRow, Debug)]
struct DriveJob {
    registration_id: i64,
    screenshot_path: String,
    stu_num: String,
    student_name: String,
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    // Logging
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::from_default_env()
                .add_directive("rust_masterclass_drive_worker=info".parse()?)
                .add_directive("rust_masterclass_service=info".parse()?),
        )
        .init();

    tracing::info!("rust-masterclass-drive-worker starting up (independent background archiver)");

    let cfg = Config::from_env()?;
    let pool = db::create_pool(&cfg.database_url, cfg.db_pool_max).await?;
    let cfg = Arc::new(cfg);

    let token_cache = drive::TokenCache::new();

    drive_loop(pool, cfg, token_cache).await;

    Ok(())
}

async fn drive_loop(pool: PgPool, cfg: Arc<Config>, cache: Arc<drive::TokenCache>) {
    let max_attempts = cfg.drive_max_attempts;
    let poll_interval = Duration::from_secs(cfg.drive_poll_interval_secs);
    let semaphore = Arc::new(Semaphore::new(cfg.drive_upload_concurrency));

    // DRIVE_MIDNIGHT_ONLY: if "true" (default), only process uploads between 00:00–05:59 local time.
    let midnight_only = std::env::var("DRIVE_MIDNIGHT_ONLY")
        .unwrap_or_else(|_| "true".to_string())
        .to_lowercase() != "false";

    tracing::info!(
        max_attempts,
        poll_interval_secs = cfg.drive_poll_interval_secs,
        concurrency = cfg.drive_upload_concurrency,
        midnight_only,
        "Drive worker loop started"
    );

    loop {
        // Midnight-only gate: skip processing outside the 00–05 hour window.
        if midnight_only {
            let current_hour = chrono::Local::now().hour();
            if current_hour >= 6 {
                tracing::debug!(
                    current_hour,
                    "Drive: outside midnight window (00–05) — sleeping 30 min"
                );
                tokio::time::sleep(Duration::from_secs(30 * 60)).await;
                continue;
            }
        }

        match poll_drive_batch(&pool, max_attempts).await {
            Ok(jobs) if jobs.is_empty() => {
                tracing::debug!("Drive: no PENDING rows — sleeping");
            }
            Ok(jobs) => {
                tracing::info!(count = jobs.len(), "Drive: processing batch");

                let mut handles = Vec::new();
                for job in jobs {
                    let permit = semaphore.clone().acquire_owned().await.unwrap();
                    let pool = pool.clone();
                    let cfg = cfg.clone();
                    let cache = cache.clone();
                    handles.push(tokio::spawn(async move {
                        let _permit = permit;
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
            Err(e) => {
                tracing::error!(error = %e, "Drive: DB poll failed — sleeping before retry");
            }
        }

        tokio::time::sleep(poll_interval).await;
    }
}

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

async fn process_one_drive_job(
    pool: &PgPool,
    cfg: &Config,
    cache: &drive::TokenCache,
    job: &DriveJob,
) -> anyhow::Result<()> {
    let reg_id = job.registration_id;

    sqlx::query(
        "UPDATE app.sports_masterclass_payment_processing \
         SET drive_upload_status = 'PROCESSING' \
         WHERE registration_id = $1",
    )
    .bind(reg_id)
    .execute(pool)
    .await?;

    let resolved_path = resolve_screenshot_path(&job.screenshot_path);
    let ext = resolved_path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("jpg")
        .to_lowercase();

    let filename = drive::build_drive_filename(&job.stu_num, &job.student_name, &ext);

    let result = async {
        let token = drive::get_access_token(cfg, pool, cache).await?;
        drive::upload_to_drive(cfg, &token, &resolved_path, &filename).await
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
            let error_msg = e.to_string();
            let is_auth_failure = matches!(e, drive::DriveError::RefreshTokenInvalid(_) | drive::DriveError::NoRefreshToken);
            if is_auth_failure {
                tracing::error!(
                    registration_id = reg_id,
                    error = %error_msg,
                    "Drive: refresh token invalid or missing — re-authorization needed."
                );
            } else {
                tracing::warn!(
                    registration_id = reg_id,
                    error = %error_msg,
                    "Drive: upload failed — will retry"
                );
            }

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
