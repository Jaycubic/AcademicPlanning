// rust-sports-attendance-service/src/attendance/reader.rs
use bigdecimal::BigDecimal;
use chrono::NaiveDate;
use sqlx::PgPool;
use std::collections::HashSet;

use super::{
    CourseTermPair, GradeOverrideRow, LoadedAttendanceRow, MasterClassBoostRow, OverrideRow,
    PunchRow, RegistrationRow, ScheduleRow, SessionRow, SpecialExemptionRow, StudentDataBundle,
};

/// Loads all necessary data for rebuilding a single student's attendance.
/// Handles registrations, loaded offline attendance, manual overrides, grade overrides,
/// special exemptions, and masterclass boosts.
/// Queries are executed concurrently with bounded internal I/O parallelism.
pub async fn load_student_data(
    pool: &PgPool,
    stu_num: &str,
    today: NaiveDate,
) -> anyhow::Result<Option<StudentDataBundle>> {
    // ── 1. Fetch registrations and loaded attendances concurrently ────────────
    let registrations_fut = sqlx::query_as::<_, RegistrationRow>(
        r#"
        SELECT id, sports_course, stu_num, student_name, coach_name, term, add_drop_date
        FROM app.sports_registered_students
        WHERE stu_num = $1
        "#
    )
    .bind(stu_num)
    .fetch_all(pool);

    let loaded_fut = sqlx::query_as::<_, LoadedAttendanceRow>(
        r#"
        SELECT id, stu_num, student_name, sports_course, term, coach_name,
               attended_count, absent_count, total_sessions, attendance_percentage, calculated_grade
        FROM app.sports_loaded_attendance
        WHERE stu_num = $1 AND is_active = true
        "#
    )
    .bind(stu_num)
    .fetch_all(pool);

    let (registrations, loaded_attendances) = tokio::try_join!(registrations_fut, loaded_fut)?;

    if registrations.is_empty() && loaded_attendances.is_empty() {
        tracing::info!(stu_num, "No registrations or loaded attendance found for student. Skipping.");
        return Ok(None);
    }

    // Collect unique sports_course list across registrations and loaded attendance
    let mut course_set = HashSet::new();
    let mut courses = Vec::new();

    for reg in &registrations {
        let c = reg.sports_course.trim().to_string();
        if course_set.insert(c.clone()) {
            courses.push(c);
        }
    }

    for loaded in &loaded_attendances {
        let c = loaded.sports_course.trim().to_string();
        if course_set.insert(c.clone()) {
            courses.push(c);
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

    // C. Past course sessions for all enrolled/loaded courses (never future sessions)
    let sessions_fut = sqlx::query_as::<_, SessionRow>(
        r#"
        SELECT id, sports_course, day, date, time_slot, start_time, end_time, term
        FROM app.sports_course_setup
        WHERE sports_course = ANY($1)
          AND date <= $2
        ORDER BY date ASC
        "#
    )
    .bind(&courses)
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

    // E. Active grade overrides
    let grade_overrides_fut = sqlx::query_as::<_, GradeOverrideRow>(
        r#"
        SELECT sports_course, term, new_grade
        FROM app.sports_grade_overrides
        WHERE stu_num = $1 AND is_active = true
        "#
    )
    .bind(stu_num)
    .fetch_all(pool);

    // F. Active special exemptions
    let special_exemptions_fut = sqlx::query_as::<_, SpecialExemptionRow>(
        r#"
        SELECT sports_course, term, exemption_percentage, new_grade
        FROM app.sports_special_exemptions
        WHERE stu_num = $1 AND is_active = true
        "#
    )
    .bind(stu_num)
    .fetch_all(pool);

    // G. Attended MasterClass attendance boosts
    let mc_boosts_fut = sqlx::query_as::<_, MasterClassBoostRow>(
        r#"
        SELECT stu_num, boosted_sport_course, term, boost_percentage
        FROM app.sports_masterclass_attendance_boost
        WHERE stu_num = $1 AND attended = true
        "#
    )
    .bind(stu_num)
    .fetch_all(pool);

    let (
        punches,
        unique_schedules,
        course_sessions,
        active_overrides,
        grade_overrides,
        special_exemptions,
        masterclass_boosts,
    ) = tokio::try_join!(
        punches_fut,
        schedules_fut,
        sessions_fut,
        overrides_fut,
        grade_overrides_fut,
        special_exemptions_fut,
        mc_boosts_fut,
    )?;

    tracing::debug!(
        stu_num,
        reg_count = registrations.len(),
        loaded_count = loaded_attendances.len(),
        punch_count = punches.len(),
        sched_count = unique_schedules.len(),
        session_count = course_sessions.len(),
        override_count = active_overrides.len(),
        grade_override_count = grade_overrides.len(),
        special_exemption_count = special_exemptions.len(),
        mc_boost_count = masterclass_boosts.len(),
        "Loaded complete student data bundle"
    );

    Ok(Some(StudentDataBundle {
        stu_num: stu_num.to_string(),
        registrations,
        punches,
        unique_schedules,
        course_sessions,
        active_overrides,
        loaded_attendances,
        grade_overrides,
        special_exemptions,
        masterclass_boosts,
    }))
}
