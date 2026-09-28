// rust-sports-attendance-service/src/attendance/detector.rs
use chrono::{DateTime, Utc};
use deadpool_redis::Pool as RedisPool;
use sqlx::PgPool;
use std::collections::HashSet;

use crate::checkpoint::get_failed_students;

/// Detects all students whose data has changed since `last_sync`,
/// plus any students currently in the failed retry queue.
pub async fn detect_affected_students(
    pool: &PgPool,
    redis_pool: &RedisPool,
    last_sync: DateTime<Utc>,
) -> anyhow::Result<Vec<String>> {
    tracing::info!(%last_sync, "Querying changed records across tables since lastSync");

    // ── 1. Query changed punches ──────────────────────────────────────────────
    let punches_fut = sqlx::query_scalar::<_, Option<String>>(
        r#"
        SELECT stu_num
        FROM app.sportsatt_devicelog1part1
        WHERE stu_num IS NOT NULL
          AND (created_at > $1 OR updated_at > $1)
        "#
    )
    .bind(last_sync)
    .fetch_all(pool);

    // ── 2. Query changed schedules ────────────────────────────────────────────
    let schedules_fut = sqlx::query_scalar::<_, Option<String>>(
        r#"
        SELECT stu_num
        FROM app.sportsstudent_unique_schedule
        WHERE stu_num IS NOT NULL
          AND updated_at > $1
        "#
    )
    .bind(last_sync)
    .fetch_all(pool);

    // ── 3. Query changed registrations ────────────────────────────────────────
    let registrations_fut = sqlx::query_scalar::<_, Option<String>>(
        r#"
        SELECT stu_num
        FROM app.sports_registered_students
        WHERE stu_num IS NOT NULL
          AND (created_at > $1 OR updated_at > $1)
        "#
    )
    .bind(last_sync)
    .fetch_all(pool);

    // Execute database reads concurrently
    let (changed_punches, changed_schedules, changed_registrations) =
        tokio::try_join!(punches_fut, schedules_fut, registrations_fut)?;

    // ── 4. Retrieve any previously failed students from Redis ─────────────────
    let failed_students = get_failed_students(redis_pool).await.unwrap_or_default();

    // ── 5. Aggregate, trim, filter, deduplicate ───────────────────────────────
    let mut unique_students = HashSet::new();

    for stu in changed_punches.into_iter().flatten() {
        let trimmed = stu.trim().to_string();
        if !trimmed.is_empty() {
            unique_students.insert(trimmed);
        }
    }

    for stu in changed_schedules.into_iter().flatten() {
        let trimmed = stu.trim().to_string();
        if !trimmed.is_empty() {
            unique_students.insert(trimmed);
        }
    }

    for stu in changed_registrations.into_iter().flatten() {
        let trimmed = stu.trim().to_string();
        if !trimmed.is_empty() {
            unique_students.insert(trimmed);
        }
    }

    for stu in failed_students {
        let trimmed = stu.trim().to_string();
        if !trimmed.is_empty() {
            unique_students.insert(trimmed);
        }
    }

    let result: Vec<String> = unique_students.into_iter().collect();

    tracing::info!(
        affected_count = result.len(),
        "Change detection complete"
    );

    Ok(result)
}
