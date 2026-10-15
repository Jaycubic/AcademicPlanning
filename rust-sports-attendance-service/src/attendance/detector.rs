// rust-sports-attendance-service/src/attendance/detector.rs
use chrono::{DateTime, Utc};
use deadpool_redis::Pool as RedisPool;
use sqlx::PgPool;
use std::collections::HashSet;

use crate::checkpoint::get_failed_students;

/// Detects all students whose data has changed since `last_sync`,
/// plus any students currently in the failed retry queue.
/// Checks:
///   1. Biometric punches (sportsatt_devicelog1part1)
///   2. Unique schedules (sportsstudent_unique_schedule)
///   3. Student registrations / Add-Drop (sports_registered_students)
///   4. Loaded offline attendance (sports_loaded_attendance)
///   5. Manual attendance edits & reverts (sports_attendance_overrides)
///   6. Grade overrides & reverts (sports_grade_overrides)
///   7. Special exemptions & reverts (sports_special_exemptions)
///   8. MasterClass attendance boosts (sports_masterclass_attendance_boost)
///   9. MasterClass manual overrides (sports_masterclass_attendance_overrides)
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

    // ── 4. Query changed loaded offline attendance ────────────────────────────
    let loaded_fut = sqlx::query_scalar::<_, Option<String>>(
        r#"
        SELECT stu_num
        FROM app.sports_loaded_attendance
        WHERE stu_num IS NOT NULL
          AND (created_at > $1 OR updated_at > $1)
        "#
    )
    .bind(last_sync)
    .fetch_all(pool);

    // ── 5. Query changed manual attendance overrides ──────────────────────────
    let att_overrides_fut = sqlx::query_scalar::<_, Option<String>>(
        r#"
        SELECT stu_num
        FROM app.sports_attendance_overrides
        WHERE stu_num IS NOT NULL
          AND (created_at > $1 OR updated_at > $1)
        "#
    )
    .bind(last_sync)
    .fetch_all(pool);

    // ── 6. Query changed grade overrides ──────────────────────────────────────
    let grade_overrides_fut = sqlx::query_scalar::<_, Option<String>>(
        r#"
        SELECT stu_num
        FROM app.sports_grade_overrides
        WHERE stu_num IS NOT NULL
          AND (created_at > $1 OR updated_at > $1)
        "#
    )
    .bind(last_sync)
    .fetch_all(pool);

    // ── 7. Query changed special exemptions ───────────────────────────────────
    let special_exemptions_fut = sqlx::query_scalar::<_, Option<String>>(
        r#"
        SELECT stu_num
        FROM app.sports_special_exemptions
        WHERE stu_num IS NOT NULL
          AND (created_at > $1 OR updated_at > $1)
        "#
    )
    .bind(last_sync)
    .fetch_all(pool);

    // ── 8. Query changed MasterClass attendance boosts ────────────────────────
    let mc_boosts_fut = sqlx::query_scalar::<_, Option<String>>(
        r#"
        SELECT stu_num
        FROM app.sports_masterclass_attendance_boost
        WHERE stu_num IS NOT NULL
          AND (created_at > $1 OR updated_at > $1)
        "#
    )
    .bind(last_sync)
    .fetch_all(pool);

    // ── 9. Query changed MasterClass attendance overrides ─────────────────────
    let mc_overrides_fut = sqlx::query_scalar::<_, Option<String>>(
        r#"
        SELECT stu_num
        FROM app.sports_masterclass_attendance_overrides
        WHERE stu_num IS NOT NULL
          AND (created_at > $1 OR updated_at > $1)
        "#
    )
    .bind(last_sync)
    .fetch_all(pool);

    // Execute database reads concurrently
    let (
        changed_punches,
        changed_schedules,
        changed_registrations,
        changed_loaded,
        changed_att_overrides,
        changed_grade_overrides,
        changed_special_exemptions,
        changed_mc_boosts,
        changed_mc_overrides,
    ) = tokio::try_join!(
        punches_fut,
        schedules_fut,
        registrations_fut,
        loaded_fut,
        att_overrides_fut,
        grade_overrides_fut,
        special_exemptions_fut,
        mc_boosts_fut,
        mc_overrides_fut,
    )?;

    // ── Retrieve any previously failed students from Redis ────────────────────
    let failed_students = get_failed_students(redis_pool).await.unwrap_or_default();

    // ── Aggregate, trim, filter, deduplicate ──────────────────────────────────
    let mut unique_students = HashSet::new();

    let all_sources = [
        changed_punches,
        changed_schedules,
        changed_registrations,
        changed_loaded,
        changed_att_overrides,
        changed_grade_overrides,
        changed_special_exemptions,
        changed_mc_boosts,
        changed_mc_overrides,
    ];

    for source in all_sources {
        for stu in source.into_iter().flatten() {
            let trimmed = stu.trim().to_string();
            if !trimmed.is_empty() {
                unique_students.insert(trimmed);
            }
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
        "Change detection complete across all 9 attendance sources"
    );

    Ok(result)
}
