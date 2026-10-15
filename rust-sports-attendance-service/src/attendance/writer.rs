// rust-sports-attendance-service/src/attendance/writer.rs
use bigdecimal::BigDecimal;
use sqlx::{PgPool, QueryBuilder};
use std::collections::HashMap;
use std::str::FromStr;

use super::AttendanceRecord;

const BULK_CHUNK_SIZE: usize = 500;

/// Atomically replaces a student's attendance records in a single transaction.
/// Preserves active manual overrides from sports_attendance_overrides and
/// ensures preserved override records receive up-to-date course grades.
pub async fn write_student_attendance(
    pool: &PgPool,
    stu_num: &str,
    records: &[AttendanceRecord],
    has_active_overrides: bool,
    course_grades: &HashMap<(String, String), String>,
) -> anyhow::Result<usize> {
    let mut tx = pool.begin().await?;

    // ── 1. Destroy old generated attendance ───────────────────────────────────
    if has_active_overrides {
        // Skip rows matching active overrides (preserve manual edits)
        sqlx::query(
            r#"
            DELETE FROM app.sports_attendance sa
            WHERE sa.stu_num = $1
              AND NOT EXISTS (
                SELECT 1 FROM app.sports_attendance_overrides sao
                WHERE sao.stu_num = $1
                  AND sao.is_active = true
                  AND sao.sports_course = sa.sports_course
                  AND sao.term = sa.term
                  AND sao.punchdate = sa.punchdate
              )
            "#
        )
        .bind(stu_num)
        .execute(&mut *tx)
        .await?;
    } else {
        // No active overrides — clean destroy
        sqlx::query(
            r#"
            DELETE FROM app.sports_attendance
            WHERE stu_num = $1
            "#
        )
        .bind(stu_num)
        .execute(&mut *tx)
        .await?;
    }

    // ── 2. Bulk insert new generated attendance records (with grade) ──────────
    let mut total_inserted = 0;

    for chunk in records.chunks(BULK_CHUNK_SIZE) {
        if chunk.is_empty() {
            continue;
        }

        let mut query_builder = QueryBuilder::new(
            r#"
            INSERT INTO app.sports_attendance 
            (stu_num, student_name, sports_course, coach_name, term, punchdate, punchtime, weekday, attendance, grade, created_at, updated_at)
            "#
        );

        query_builder.push_values(chunk, |mut b, rec| {
            b.push_bind(&rec.stu_num)
                .push_bind(&rec.student_name)
                .push_bind(&rec.sports_course)
                .push_bind(&rec.coach_name)
                .push_bind(&rec.term)
                .push_bind(&rec.punchdate)
                .push_bind(&rec.punchtime)
                .push_bind(&rec.weekday)
                .push_bind(&rec.attendance)
                .push_bind(&rec.grade)
                .push("NOW()")
                .push("NOW()");
        });

        let query = query_builder.build();
        query.execute(&mut *tx).await?;
        total_inserted += chunk.len();
    }

    // ── 3. Update grade on preserved override rows for this student ───────────
    for ((sports_course, term_str), grade) in course_grades {
        if let Ok(term_val) = BigDecimal::from_str(term_str) {
            sqlx::query(
                r#"
                UPDATE app.sports_attendance
                SET grade = $1, updated_at = NOW()
                WHERE stu_num = $2 AND sports_course = $3 AND term = $4
                "#
            )
            .bind(grade)
            .bind(stu_num)
            .bind(sports_course)
            .bind(term_val)
            .execute(&mut *tx)
            .await?;
        }
    }

    // ── 4. Commit transaction ─────────────────────────────────────────────────
    tx.commit().await?;

    tracing::info!(
        stu_num,
        inserted_count = total_inserted,
        "Transaction committed — student attendance rebuild complete with grades"
    );

    Ok(total_inserted)
}
