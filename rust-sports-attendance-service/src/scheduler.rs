// rust-sports-attendance-service/src/scheduler.rs
use chrono::{DateTime, Utc};
use deadpool_redis::Pool as RedisPool;
use sqlx::PgPool;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::RwLock;

use crate::attendance::{
    detector::detect_affected_students, rebuilder::rebuild_attendance_for_student,
};
use crate::checkpoint::{add_failed_student, get_last_sync, remove_failed_student, set_last_sync};
use crate::config::Config;
use crate::lock::{DistributedLock, DEFAULT_LOCK_KEY};

#[derive(Debug, Default)]
pub struct GenerationStatus {
    pub is_running: AtomicBool,
    pub current_student: RwLock<Option<String>>,
    pub affected_count: AtomicUsize,
    pub processed_success: AtomicUsize,
    pub processed_failed: AtomicUsize,
    pub last_sync: RwLock<Option<DateTime<Utc>>>,
    pub last_run_duration_ms: AtomicU64,
    pub last_error: RwLock<Option<String>>,
}

/// Runs a single sports attendance generation cycle with distributed lock protection.
pub async fn run_generation_cycle(
    pool: &PgPool,
    redis_pool: &RedisPool,
    cfg: &Config,
    status: &Arc<GenerationStatus>,
) -> anyhow::Result<()> {
    // ── 1. Acquire distributed Redis lock ─────────────────────────────────────
    let lock = match DistributedLock::try_acquire(redis_pool, DEFAULT_LOCK_KEY, cfg.lock_ttl_secs).await? {
        Some(l) => l,
        None => {
            tracing::warn!("generateSportsAttendance cycle skipped — lock is held by another process/run");
            return Ok(());
        }
    };

    let start_instant = Instant::now();
    let run_start_time = Utc::now();
    // India Standard Time (UTC + 05:30)
    let today_ist = (run_start_time + chrono::Duration::hours(5) + chrono::Duration::minutes(30)).date_naive();

    status.is_running.store(true, Ordering::SeqCst);
    status.processed_success.store(0, Ordering::SeqCst);
    status.processed_failed.store(0, Ordering::SeqCst);

    let run_result = async {
        let last_sync = get_last_sync(redis_pool).await?;
        *status.last_sync.write().await = Some(last_sync);

        // ── 2. Detect affected students ───────────────────────────────────────
        let affected_stu_nums = detect_affected_students(pool, redis_pool, last_sync).await?;
        status.affected_count.store(affected_stu_nums.len(), Ordering::SeqCst);

        if affected_stu_nums.is_empty() {
            tracing::info!("No changes detected. Skipping generation.");
            return Ok::<(), anyhow::Error>(());
        }

        tracing::info!(
            count = affected_stu_nums.len(),
            "Rebuilding attendance for affected students (MAX_CONCURRENT_STUDENTS=1)..."
        );

        let mut any_failed = false;

        // ── 3. Sequential rebuild per student ─────────────────────────────────
        for stu_num in &affected_stu_nums {
            *status.current_student.write().await = Some(stu_num.clone());

            match rebuild_attendance_for_student(pool, stu_num, today_ist).await {
                Ok(_) => {
                    status.processed_success.fetch_add(1, Ordering::SeqCst);
                    let _ = remove_failed_student(redis_pool, stu_num).await;
                }
                Err(err) => {
                    status.processed_failed.fetch_add(1, Ordering::SeqCst);
                    any_failed = true;
                    tracing::error!(
                        stu_num,
                        ?err,
                        "Failed to rebuild attendance for student. Continuing with others."
                    );
                    let _ = add_failed_student(redis_pool, stu_num).await;
                }
            }
        }

        *status.current_student.write().await = None;

        // ── 4. Advance checkpoint only if all detected students succeeded ──────
        if !any_failed {
            set_last_sync(redis_pool, run_start_time).await?;
            *status.last_sync.write().await = Some(run_start_time);
            tracing::info!(%run_start_time, "All students processed successfully. Advanced lastSync checkpoint.");
        } else {
            tracing::warn!("One or more student rebuilds failed. Kept checkpoint at previous timestamp so changes are not lost.");
        }

        Ok(())
    }
    .await;

    // ── 5. Record completion and release lock ──────────────────────────────────
    let duration = start_instant.elapsed();
    status.last_run_duration_ms.store(duration.as_millis() as u64, Ordering::SeqCst);
    status.is_running.store(false, Ordering::SeqCst);

    if let Err(ref e) = run_result {
        tracing::error!(?e, "Error occurred during generation cycle");
        *status.last_error.write().await = Some(e.to_string());
    } else {
        *status.last_error.write().await = None;
    }

    if let Err(err) = lock.release(redis_pool).await {
        tracing::error!(?err, "Error releasing distributed lock");
    }

    tracing::info!(duration_ms = duration.as_millis(), "Generation cycle finished");
    run_result
}

/// Spawns the recurring background scheduler task.
pub fn start_scheduler(
    pool: PgPool,
    redis_pool: RedisPool,
    cfg: Arc<Config>,
    status: Arc<GenerationStatus>,
) {
    tokio::spawn(async move {
        tracing::info!(
            interval_secs = cfg.schedule_interval_secs,
            "Starting sports attendance generation background scheduler"
        );

        // Initial run on startup (mirrors Node.js startCronJob initial run)
        if let Err(err) = run_generation_cycle(&pool, &redis_pool, &cfg, &status).await {
            tracing::error!(?err, "Initial startup generation run failed");
        }

        let mut interval = tokio::time::interval(Duration::from_secs(cfg.schedule_interval_secs));
        // First tick completes immediately, skip it since we just ran
        interval.tick().await;

        loop {
            interval.tick().await;
            tracing::debug!("Scheduler tick triggered");
            if let Err(err) = run_generation_cycle(&pool, &redis_pool, &cfg, &status).await {
                tracing::error!(?err, "Scheduled generation cycle failed");
            }
        }
    });
}
