// rust-masterclass-service/src/handlers/register.rs
// POST /api/masterclass/register
// Registers a student for one selected MasterClass event (§5.6)

use actix_web::{web, HttpResponse};
use chrono::{DateTime, Utc};
use rand::seq::SliceRandom;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::sync::LazyLock;
use crate::handlers::AppState;
use crate::models::errors::ServiceError;
use crate::models::qr::{ActiveQrResponse, QrCodeRow};

static UTR_REGEX: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[0-9]{12}$").unwrap());

#[derive(Debug, Deserialize)]
pub struct RegisterStudentRequest {
    pub stu_num: String,
    pub event_uid: String,
    pub boosted_sport_course: String,
    pub transaction_id: String,
    pub qr_code_id: i32,
}

#[derive(Debug, Serialize)]
pub struct RegistrationCreatedResponse {
    pub id: i32,
    pub event_uid: String,
    pub stu_num: String,
    pub student_name: String,
    pub batch: String,
    pub boosted_sport_course: String,
    pub transaction_id: String,
    pub qr_account_name: Option<String>,
    pub fee_charged: Option<f64>,
    pub is_emergency_registration: bool,
    pub submitted_at: String,
}

#[derive(Debug, sqlx::FromRow)]
struct SettingsCheckRow {
    pub opens_at: DateTime<Utc>,
    pub closes_at: DateTime<Utc>,
    pub regular_fee_str: String,
    pub emergency_fee_str: String,
    pub emergency_override_active: bool,
}

#[derive(Debug, sqlx::FromRow)]
struct EventStatusRow {
    pub status: String,
}

#[derive(Debug, sqlx::FromRow)]
struct RegCourseRow {
    pub sports_course: String,
    pub student_name: String,
    pub add_drop_date: Option<String>,
}

#[derive(Debug, sqlx::FromRow)]
struct StudentNameBatchRow {
    pub first_name: Option<String>,
    pub last_name: Option<String>,
    pub student_batch: Option<String>,
}

#[derive(Debug, sqlx::FromRow)]
struct AttRow {
    pub attendance: String,
}

#[derive(Debug, sqlx::FromRow)]
struct InsertedRegRow {
    pub id: i32,
    pub event_uid: String,
    pub stu_num: String,
    pub student_name: String,
    pub batch: Option<String>,
    pub boosted_sport_course: String,
    pub transaction_id: String,
    pub qr_account_name: Option<String>,
    pub is_emergency_registration: bool,
    pub fee_charged_str: Option<String>,
    pub submitted_at: DateTime<Utc>,
}

pub async fn register_student(
    state: web::Data<AppState>,
    body: web::Json<RegisterStudentRequest>,
) -> Result<HttpResponse, ServiceError> {
    let stu_num = body.stu_num.trim();
    let event_uid = body.event_uid.trim();
    let boosted_sport_course = body.boosted_sport_course.trim();
    let transaction_id = body.transaction_id.trim();
    let qr_code_id = body.qr_code_id;

    if stu_num.is_empty() || event_uid.is_empty() || boosted_sport_course.is_empty() {
        return Err(ServiceError::BadRequest("stu_num, event_uid, and boosted_sport_course are required.".into()));
    }

    // 1. Re-check registration window & emergency override
    let settings = sqlx::query_as::<_, SettingsCheckRow>(
        r#"
        SELECT
            opens_at,
            closes_at,
            regular_fee::text AS regular_fee_str,
            emergency_fee::text AS emergency_fee_str,
            emergency_override_active
        FROM app.sports_masterclass_registration_settings
        WHERE id = 1
        "#
    )
    .fetch_optional(&state.db)
    .await
    .map_err(|e| ServiceError::Internal(format!("Failed to check registration settings: {}", e)))?;

    let (is_open, is_emergency, fee_str) = match settings {
        Some(s) => {
            let now = Utc::now();
            let in_window = now >= s.opens_at && now <= s.closes_at;
            let open = s.emergency_override_active || in_window;
            let fee = if s.emergency_override_active {
                s.emergency_fee_str
            } else {
                s.regular_fee_str
            };
            (open, s.emergency_override_active, fee)
        }
        None => (false, false, "200.00".into()),
    };

    if !is_open {
        return Err(ServiceError::Closed("Registration is currently closed.".into()));
    }

    // 2. Validate UTR format: exactly 12 numeric digits
    if !UTR_REGEX.is_match(transaction_id) {
        return Err(ServiceError::BadRequest("UTR must be exactly 12 numeric digits.".into()));
    }

    // 3. Verify event exists and is ACTIVE
    let event_check = sqlx::query_as::<_, EventStatusRow>(
        r#"
        SELECT status
        FROM app.sports_masterclass_events
        WHERE event_uid = $1
        "#
    )
    .bind(event_uid)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| ServiceError::Internal(format!("DB error verifying event: {}", e)))?;

    match event_check {
        Some(ev) if ev.status == "ACTIVE" => {}
        Some(_) => return Err(ServiceError::BadRequest("The selected MasterClass event is no longer active.".into())),
        None => return Err(ServiceError::NotFound("MasterClass event not found.".into())),
    }

    // 4. Check for duplicate registration by same student for this event
    let existing_reg = sqlx::query_scalar::<_, i32>(
        r#"
        SELECT 1
        FROM app.sports_masterclass_registrations
        WHERE stu_num = $1 AND event_uid = $2
        LIMIT 1
        "#
    )
    .bind(stu_num)
    .bind(event_uid)
    .fetch_optional(&state.db)
    .await
    .unwrap_or(None);

    if existing_reg.is_some() {
        return Err(ServiceError::Conflict("You are already registered for this MasterClass event.".into()));
    }

    // 5. Check duplicate UTR globally
    let existing_utr = sqlx::query_scalar::<_, i32>(
        r#"
        SELECT 1
        FROM app.sports_masterclass_registrations
        WHERE transaction_id = $1
        LIMIT 1
        "#
    )
    .bind(transaction_id)
    .fetch_optional(&state.db)
    .await
    .unwrap_or(None);

    if existing_utr.is_some() {
        return Err(ServiceError::BadRequest(
            "This UTR has already been used for a registration. If you paid separately for each event, use the UTR from that specific payment.".into()
        ));
    }

    // 6. Validate qr_code_id still active; if stale, trigger QR_STALE flow
    let qr_row = sqlx::query_as::<_, QrCodeRow>(
        r#"
        SELECT id, label, account_holder_name, upi_vpa, image_path, is_active
        FROM app.sports_masterclass_qr_codes
        WHERE id = $1
        "#
    )
    .bind(qr_code_id)
    .fetch_optional(&state.db)
    .await
    .unwrap_or(None);

    let active_qr_row = match qr_row {
        Some(qr) if qr.is_active => qr,
        _ => {
            // Find a fresh random active QR
            let active_qrs = sqlx::query_as::<_, QrCodeRow>(
                r#"
                SELECT id, label, account_holder_name, upi_vpa, image_path, is_active
                FROM app.sports_masterclass_qr_codes
                WHERE is_active = true
                "#
            )
            .fetch_all(&state.db)
            .await
            .unwrap_or_default();

            if let Some(fresh_qr) = active_qrs.choose(&mut rand::thread_rng()) {
                let img_url = if fresh_qr.image_path.starts_with('/') || fresh_qr.image_path.starts_with("http") {
                    fresh_qr.image_path.clone()
                } else {
                    format!("/masterclass-qr/{}", fresh_qr.image_path)
                };
                return Err(ServiceError::StaleQr(ActiveQrResponse {
                    id: fresh_qr.id,
                    account_holder_name: fresh_qr.account_holder_name.clone(),
                    upi_vpa: fresh_qr.upi_vpa.clone(),
                    image_url: img_url,
                }));
            } else {
                return Err(ServiceError::BadRequest("No active payment QR codes configured.".into()));
            }
        }
    };

    // 7. Snapshot student info and courses
    let student_courses = sqlx::query_as::<_, RegCourseRow>(
        r#"
        SELECT sports_course, student_name, add_drop_date
        FROM app.sports_registered_students
        WHERE stu_num = $1
        "#
    )
    .bind(stu_num)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let active_courses: Vec<String> = student_courses
        .iter()
        .filter(|r| {
            if let Some(ref d) = r.add_drop_date {
                !d.to_uppercase().contains("DROPPED")
            } else {
                true
            }
        })
        .map(|r| r.sports_course.clone())
        .collect();

    let sport_course_1 = active_courses.get(0).cloned();
    let sport_course_2 = active_courses.get(1).cloned();
    let sport_course_3 = active_courses.get(2).cloned();

    // Student name and batch from student_master or registered row
    let master_row = sqlx::query_as::<_, StudentNameBatchRow>(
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
                student_courses.first().map(|r| r.student_name.clone()).unwrap_or_else(|| "Student".into())
            } else {
                full_name
            };
            (name, m.student_batch)
        }
        None => {
            let name = student_courses.first().map(|r| r.student_name.clone()).unwrap_or_else(|| "Student".into());
            (name, None)
        }
    };

    // Compute pre_registration_attendance_pct for boosted_sport_course
    let att_rows = sqlx::query_as::<_, AttRow>(
        r#"
        SELECT attendance
        FROM app.sports_attendance
        WHERE stu_num = $1 AND sports_course = $2
        "#
    )
    .bind(stu_num)
    .bind(boosted_sport_course)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let total = att_rows.len();
    let present = att_rows.iter().filter(|a| a.attendance == "P").count();
    let pre_att_pct = if total > 0 {
        Some(((present as f64 / total as f64) * 1000.0).round() / 10.0)
    } else {
        Some(0.0)
    };

    let fee_num: f64 = fee_str.parse().unwrap_or(200.0);

    // 8. Insert into app.sports_masterclass_registrations
    let inserted = sqlx::query_as::<_, InsertedRegRow>(
        r#"
        INSERT INTO app.sports_masterclass_registrations (
            event_uid,
            stu_num,
            student_name,
            batch,
            sport_course_1,
            sport_course_2,
            sport_course_3,
            boosted_sport_course,
            pre_registration_attendance_pct,
            transaction_id,
            qr_code_id,
            qr_account_name,
            is_emergency_registration,
            fee_charged,
            submitted_at
        ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, CURRENT_TIMESTAMP
        )
        RETURNING
            id,
            event_uid,
            stu_num,
            student_name,
            batch,
            boosted_sport_course,
            transaction_id,
            qr_account_name,
            is_emergency_registration,
            fee_charged::text AS fee_charged_str,
            submitted_at
        "#
    )
    .bind(event_uid)
    .bind(stu_num)
    .bind(&student_name)
    .bind(&batch)
    .bind(sport_course_1)
    .bind(sport_course_2)
    .bind(sport_course_3)
    .bind(boosted_sport_course)
    .bind(pre_att_pct)
    .bind(transaction_id)
    .bind(active_qr_row.id)
    .bind(&active_qr_row.account_holder_name)
    .bind(is_emergency)
    .bind(fee_num)
    .fetch_one(&state.db)
    .await
    .map_err(|e| {
        tracing::error!("Error inserting registration row: {}", e);
        if e.to_string().contains("uq_masterclass_reg_transaction_id") {
            ServiceError::BadRequest("This UTR has already been used for a registration. If you paid separately for each event, use the UTR from that specific payment.".into())
        } else if e.to_string().contains("uq_masterclass_reg_student_event") {
            ServiceError::Conflict("You are already registered for this MasterClass event.".into())
        } else {
            ServiceError::Internal(format!("Failed to save registration: {}", e))
        }
    })?;

    Ok(HttpResponse::Created().json(RegistrationCreatedResponse {
        id: inserted.id,
        event_uid: inserted.event_uid,
        stu_num: inserted.stu_num,
        student_name: inserted.student_name,
        batch: inserted.batch.unwrap_or_default(),
        boosted_sport_course: inserted.boosted_sport_course,
        transaction_id: inserted.transaction_id,
        qr_account_name: inserted.qr_account_name,
        fee_charged: inserted.fee_charged_str.and_then(|s| s.parse().ok()),
        is_emergency_registration: inserted.is_emergency_registration,
        submitted_at: inserted.submitted_at.to_rfc3339(),
    }))
}
