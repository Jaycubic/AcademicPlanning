// rust-masterclass-service/src/handlers/lookup.rs
// POST /api/masterclass/lookup
// Student ID lookup → returns profile, eligible courses with live attendance %, open events,
// already registered events, and smart default course (§5.5, §3.2)

use actix_web::{web, HttpResponse};
use crate::handlers::AppState;
use crate::models::errors::ServiceError;
use crate::models::event::OpenEvent;
use crate::models::student::{
    AlreadyRegisteredEvent, EligibleCourse, StudentLookupRequest, StudentLookupResponse,
};

#[derive(Debug, sqlx::FromRow)]
struct RegStudentRow {
    pub sports_course: String,
    pub student_name: String,
    pub add_drop_date: Option<String>,
}

#[derive(Debug, sqlx::FromRow)]
struct StudentMasterRow {
    pub first_name: Option<String>,
    pub last_name: Option<String>,
    pub student_batch: Option<String>,
}

#[derive(Debug, sqlx::FromRow)]
struct AttendancePunchRow {
    pub attendance: String,
}

#[derive(Debug, sqlx::FromRow)]
struct EventDbRow {
    pub event_uid: Option<String>,
    pub event_name: String,
    pub event_date_str: String,
    pub start_time_str: String,
    pub end_time_str: String,
    pub venue: Option<String>,
    pub boost_pct_str: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, sqlx::FromRow)]
struct AlreadyRegRow {
    pub event_uid: String,
    pub boosted_sport_course: String,
}

pub async fn lookup_student(
    state: web::Data<AppState>,
    body: web::Json<StudentLookupRequest>,
) -> Result<HttpResponse, ServiceError> {
    let stu_num = body.stu_num.trim();
    if stu_num.is_empty() {
        return Err(ServiceError::BadRequest("Student ID (stu_num) is required.".into()));
    }

    // 1. Check registered sports courses for this student
    let reg_rows = sqlx::query_as::<_, RegStudentRow>(
        r#"
        SELECT sports_course, student_name, add_drop_date
        FROM app.sports_registered_students
        WHERE stu_num = $1
        "#
    )
    .bind(stu_num)
    .fetch_all(&state.db)
    .await
    .map_err(|e| {
        tracing::error!("DB error querying sports_registered_students: {}", e);
        ServiceError::Internal(format!("Database error: {}", e))
    })?;

    // Filter active courses (exclude rows where add_drop_date contains DROPPED)
    let active_reg_rows: Vec<RegStudentRow> = reg_rows
        .into_iter()
        .filter(|r| {
            if let Some(ref date_str) = r.add_drop_date {
                !date_str.to_uppercase().contains("DROPPED")
            } else {
                true
            }
        })
        .collect();

    // 2. Lookup student master details for first_name, last_name, batch
    let master_row = sqlx::query_as::<_, StudentMasterRow>(
        r#"
        SELECT first_name, last_name, student_batch
        FROM app.student_master
        WHERE cvue_studentno = $1
        LIMIT 1
        "#
    )
    .bind(stu_num)
    .fetch_optional(&state.db)
    .await
    .unwrap_or(None);

    let (student_name, batch) = match master_row {
        Some(m) => {
            let full_name = format!(
                "{} {}",
                m.first_name.unwrap_or_default().trim(),
                m.last_name.unwrap_or_default().trim()
            )
            .trim()
            .to_string();

            let name = if full_name.is_empty() {
                active_reg_rows
                    .first()
                    .map(|r| r.student_name.clone())
                    .unwrap_or_else(|| "Student".into())
            } else {
                full_name
            };

            (name, m.student_batch.unwrap_or_default())
        }
        None => {
            let name = active_reg_rows
                .first()
                .map(|r| r.student_name.clone())
                .unwrap_or_else(|| "Student".into());
            (name, String::new())
        }
    };

    // 3. For each active sports course, compute live attendance %
    let mut eligible_courses = Vec::new();
    for reg in &active_reg_rows {
        let att_rows = sqlx::query_as::<_, AttendancePunchRow>(
            r#"
            SELECT attendance
            FROM app.sports_attendance
            WHERE stu_num = $1 AND sports_course = $2
            "#
        )
        .bind(stu_num)
        .bind(&reg.sports_course)
        .fetch_all(&state.db)
        .await
        .unwrap_or_default();

        let total = att_rows.len();
        let present = att_rows.iter().filter(|a| a.attendance == "P").count();
        let attendance_pct = if total > 0 {
            ((present as f64 / total as f64) * 1000.0).round() / 10.0
        } else {
            0.0
        };

        eligible_courses.push(EligibleCourse {
            sports_course: reg.sports_course.clone(),
            attendance_pct,
        });
    }

    // 4. Query active MasterClass events
    let event_rows = sqlx::query_as::<_, EventDbRow>(
        r#"
        SELECT
            event_uid,
            event_name,
            event_date::text AS event_date_str,
            start_time::text AS start_time_str,
            end_time::text AS end_time_str,
            venue,
            boost_percentage::text AS boost_pct_str,
            notes
        FROM app.sports_masterclass_events
        WHERE status = 'ACTIVE'
        ORDER BY event_date ASC, start_time ASC
        "#
    )
    .fetch_all(&state.db)
    .await
    .map_err(|e| {
        tracing::error!("DB error querying sports_masterclass_events: {}", e);
        ServiceError::Internal(format!("Database error: {}", e))
    })?;

    let open_events: Vec<OpenEvent> = event_rows
        .into_iter()
        .map(|e| {
            let boost_percentage = e
                .boost_pct_str
                .and_then(|s| s.parse::<f64>().ok())
                .unwrap_or(10.0);

            OpenEvent {
                event_uid: e.event_uid.unwrap_or_default(),
                event_name: e.event_name,
                event_date: e.event_date_str,
                start_time: e.start_time_str,
                end_time: e.end_time_str,
                venue: e.venue,
                boost_percentage,
                notes: e.notes,
            }
        })
        .collect();

    // 5. Query already registered events for this student
    let already_reg_rows = sqlx::query_as::<_, AlreadyRegRow>(
        r#"
        SELECT event_uid, boosted_sport_course
        FROM app.sports_masterclass_registrations
        WHERE stu_num = $1
        "#
    )
    .bind(stu_num)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let already_registered: Vec<AlreadyRegisteredEvent> = already_reg_rows
        .into_iter()
        .map(|r| AlreadyRegisteredEvent {
            event_uid: r.event_uid,
            boosted_sport_course: r.boosted_sport_course,
        })
        .collect();

    // 6. Smart default course calculation (§3.2 step 4)
    let suggested_default_course = if eligible_courses.len() > 1 {
        // Find first course not already chosen in previous registrations
        let unboosted = eligible_courses.iter().find(|c| {
            !already_registered
                .iter()
                .any(|r| r.boosted_sport_course == c.sports_course)
        });
        unboosted.map(|c| c.sports_course.clone())
    } else {
        None
    };

    Ok(HttpResponse::Ok().json(StudentLookupResponse {
        stu_num: stu_num.to_string(),
        student_name,
        batch,
        eligible_courses,
        open_events,
        already_registered,
        suggested_default_course,
    }))
}
