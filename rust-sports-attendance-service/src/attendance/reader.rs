// rust-sports-attendance-service/src/attendance/reader.rs
use bigdecimal::BigDecimal;
use chrono::NaiveDate;
use sqlx::PgPool;
use std::collections::HashSet;

use super::{
    CourseTermPair, OverrideRow, PunchRow, RegistrationRow, ScheduleRow, SessionRow,
    StudentDataBundle,
};

/// Loads all necessary data for rebuilding a single student's attendance.
/// Queries are executed concurrently with bounded internal I/O parallelism.
pub async fn load_student_data(
    pool: &PgPool,
    stu_num: &str,
    today: NaiveDate,
) -> anyhow::Result<Option<StudentDataBundle>> {
    // ── 1. Fetch registrations for this student ───────────────────────────────
    let registrations = sqlx::query_as::<_, RegistrationRow>(
        r#"
        SELECT id, sports_course, stu_num, student_name, coach_name, term, add_drop_date
        FROM app.sports_registered_students
        WHERE stu_num = $1
        "#
    )
    .bind(stu_num)
    .fetch_all(pool)
    .await?;

    if registrations.is_empty() {
        tracing::info!(stu_num, "No registrations found for student. Skipping.");
        return Ok(None);
    }

    // Collect unique (sports_course, term) pairs
    let mut pair_set = HashSet::new();
    let mut courses = Vec::new();
    let mut terms = Vec::new();

    for reg in &registrations {
        let pair = CourseTermPair {
            sports_course: reg.sports_course.clone(),
            term_str: reg.term.to_string(),
        };
        if pair_set.insert(pair) {
            courses.push(reg.sports_course.clone());
            terms.push(reg.term.clone());
        }
    }

    // ── 2. Run independent queries concurrently via tokio::try_join! ──────────

    // A. Punches
    let punches_fut = sqlx::query_as::<_, PunchRow>(
        r#"
        SELECT local_id, stu_num, student_name, punch_date, punch_time, weekday, pa
        FROM app.sportsatt_devicelog1part1
        WHERE stu_num = $1
        "#
    )
    .bind(stu_num)
    .fetch_all(pool);

    // B. Unique schedules
    let schedules_fut = sqlx::query_as::<_, ScheduleRow>(
        r#"
        SELECT id, stu_num, coach_name, sports_course, student_name, term, time_slot, schedule
        FROM app.sportsstudent_unique_schedule
        WHERE stu_num = $1
        "#
    )
    .bind(stu_num)
    .fetch_all(pool);

    // C. Past course sessions (never future sessions)
    let sessions_fut = sqlx::query_as::<_, SessionRow>(
        r#"
        SELECT id, sports_course, day, date, time_slot, start_time, end_time, term
        FROM app.sports_course_setup
        WHERE (sports_course, term) IN (
            SELECT UNNEST($1::text[]), UNNEST($2::numeric[])
        )
        AND date <= $3
        ORDER BY date ASC
        "#
    )
    .bind(&courses)
    .bind(&terms)
    .bind(today)
    .fetch_all(pool);

    // D. Active manual overrides
    let overrides_fut = sqlx::query_as::<_, OverrideRow>(
        r#"
        SELECT sports_course, term, punchdate
        FROM app.sports_attendance_overrides
        WHERE stu_num = $1 AND is_active = true
        "#
    )
    .bind(stu_num)
    .fetch_all(pool);

    let (punches, unique_schedules, course_sessions, active_overrides) =
        tokio::try_join!(punches_fut, schedules_fut, sessions_fut, overrides_fut)?;

    tracing::debug!(
        stu_num,
        reg_count = registrations.len(),
        punch_count = punches.len(),
        sched_count = unique_schedules.len(),
        session_count = course_sessions.len(),
        override_count = active_overrides.len(),
        "Loaded student data bundle"
    );

    Ok(Some(StudentDataBundle {
        stu_num: stu_num.to_string(),
        registrations,
        punches,
        unique_schedules,
        course_sessions,
        active_overrides,
    }))
}
