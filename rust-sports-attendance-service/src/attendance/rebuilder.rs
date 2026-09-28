// rust-sports-attendance-service/src/attendance/rebuilder.rs
use chrono::NaiveDate;
use sqlx::PgPool;

use super::{
    engine::compute_student_attendance, reader::load_student_data,
    writer::write_student_attendance,
};

/// Orchestrates the full attendance rebuild for a single student:
///   1. Loads registrations, punches, unique schedules, course sessions, overrides (concurrent I/O)
///   2. Computes attendance records and filters active overrides (in-memory)
///   3. Atomically destroys old non-overridden rows and bulk inserts new ones (one transaction)
pub async fn rebuild_attendance_for_student(
    pool: &PgPool,
    stu_num: &str,
    today: NaiveDate,
) -> anyhow::Result<usize> {
    tracing::info!(stu_num, "Rebuilding attendance for student");

    // ── 1. Fetch student data bundle ──────────────────────────────────────────
    let bundle = match load_student_data(pool, stu_num, today).await? {
        Some(b) => b,
        None => {
            // Student has no active sports registrations
            return Ok(0);
        }
    };

    let has_active_overrides = !bundle.active_overrides.is_empty();

    // ── 2. In-memory attendance calculation ───────────────────────────────────
    let (records_to_create, skipped_overrides) = compute_student_attendance(bundle, today);

    tracing::debug!(
        stu_num,
        to_create = records_to_create.len(),
        skipped_overrides,
        "Computed attendance records"
    );

    // ── 3. Transactional atomic write ─────────────────────────────────────────
    let inserted = write_student_attendance(
        pool,
        stu_num,
        &records_to_create,
        has_active_overrides,
    )
    .await?;

    Ok(inserted)
}
