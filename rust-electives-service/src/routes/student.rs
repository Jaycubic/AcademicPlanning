use actix_web::{web, HttpRequest, Scope, HttpResponse};
use chrono::{DateTime, Utc};
use serde::Deserialize;
use serde_json::json;
use sha2::{Digest, Sha256};
use sqlx::{Postgres, Row, Transaction};
use uuid::Uuid;

use crate::{
    auth::{require_same_origin, require_student_session, StudentSession},
    domain::{cycle_is_open, validate_selection_set},
    errors::ApiError,
    state::AppState,
};

pub fn scope() -> Scope {
    web::scope("/student")
        .route("/cycles", web::get().to(list_cycles))
        .route("/cycles/{cycle_id}/options", web::get().to(options))
        .route(
            "/cycles/{cycle_id}/selection",
            web::get().to(selection),
        )
        .route(
            "/cycles/{cycle_id}/draft",
            web::put().to(save_draft),
        )
        .route(
            "/cycles/{cycle_id}/submit",
            web::post().to(submit),
        )
        .route(
            "/cycles/{cycle_id}/receipt",
            web::get().to(receipt),
        )
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SelectionRequest {
    course_codes: Vec<String>,
}

#[derive(sqlx::FromRow)]
#[allow(dead_code)]
struct CycleRow {
    id: Uuid,
    planning_cycle_id: i32,
    academic_year: String,
    semester_norm: String,
    batch: String,
    program_level: String,
    department: Option<String>,
    status: String,
    display_title: String,
    opens_at: DateTime<Utc>,
    closes_at: DateTime<Utc>,
    candidate_version: i32,
    policy_version: i32,
    policy_id: Uuid,
    minimum_target_credits: sqlx::types::BigDecimal,
    maximum_elective_count: Option<i32>,
    credit_basis_statuses: Vec<String>,
    group_rules: serde_json::Value,
}

async fn list_cycles(
    request: HttpRequest,
    state: web::Data<AppState>,
) -> Result<HttpResponse, ApiError> {
    let session = require_student_session(&request, &state).await?;
    let profile = student_profile(&state, &session.student_id).await?;
    let program_level = profile_program_level(&profile.degree)?;
    let rows = sqlx::query(
        "SELECT c.id, c.planning_cycle_id, c.academic_year, c.semester_norm,
               c.batch, c.program_level, c.department, c.status, c.display_title, c.opens_at, c.closes_at,
                c.candidate_version, c.policy_version, p.id AS policy_id,
                p.minimum_target_credits, p.maximum_elective_count,
                p.credit_basis_statuses, p.group_rules
         FROM app.elective_portal_cycle c
         JOIN app.elective_portal_policy p
           ON p.cycle_id = c.id AND p.version = c.policy_version AND p.status = 'PUBLISHED'
         WHERE c.batch = $1 AND c.program_level = $2
           AND c.status IN ('PUBLISHED', 'OPEN', 'PAUSED', 'CLOSED')
           AND EXISTS (
             SELECT 1 FROM app.plan_allocation a
             WHERE a.cycle_id = c.planning_cycle_id AND a.student_id = $3
               AND a.batch = c.batch AND a.semester_norm = c.semester_norm
               AND a.academic_year = c.academic_year AND a.alloc_class = 'ELECTIVE'
               AND a.locked = false
               AND a.status IN ('ELIGIBLE', 'SELECTED')
               AND (c.department IS NULL OR a.department = c.department)
           )
         ORDER BY c.opens_at DESC, c.created_at DESC",
    )
    .bind(profile.batch)
    .bind(program_level)
    .bind(&session.student_id)
    .fetch_all(&state.postgres)
    .await?;

    let mut cycles = Vec::with_capacity(rows.len());
    for row in rows {
        let cycle: CycleRow = sqlx::FromRow::from_row(&row).map_err(|_| ApiError::Internal)?;
        let is_open = cycle_is_open(
            cycle.status == "OPEN",
            cycle.opens_at,
            cycle.closes_at,
            Utc::now(),
        );
        cycles.push(json!({
            "id": cycle.id,
            "academicYear": cycle.academic_year,
            "semester": cycle.semester_norm,
            "batch": cycle.batch,
            "programLevel": cycle.program_level,
            "title": cycle.display_title,
            "opensAt": cycle.opens_at,
            "closesAt": cycle.closes_at,
            "isOpen": is_open
        }));
    }
    Ok(HttpResponse::Ok()
        .insert_header(("Cache-Control", "no-store"))
        .json(json!({"data": {"cycles": cycles}})))
}

async fn options(
    request: HttpRequest,
    state: web::Data<AppState>,
    cycle_id: web::Path<Uuid>,
) -> Result<HttpResponse, ApiError> {
    let session = require_student_session(&request, &state).await?;
    let profile = student_profile(&state, &session.student_id).await?;
    let cycle = load_student_cycle(&state, cycle_id.into_inner(), &profile).await?;
    let (base_credits, options) =
        load_options(&state, &session.student_id, &cycle, &profile).await?;
    let eligible_credits = options
        .iter()
        .filter(|option| option.get("alreadySelected").and_then(|value| value.as_bool()) != Some(true))
        .filter_map(|option| option.get("credits").and_then(|value| value.as_f64()))
        .sum::<f64>();
    let saved_choices = options
        .iter()
        .filter(|option| option.get("alreadySelected").and_then(|value| value.as_bool()) == Some(true))
        .cloned()
        .collect::<Vec<_>>();
    let eligible_options = options
        .into_iter()
        .filter(|option| option.get("alreadySelected").and_then(|value| value.as_bool()) != Some(true))
        .collect::<Vec<_>>();
    let selected_credits = saved_choices
        .iter()
        .filter_map(|option| option.get("credits").and_then(|value| value.as_f64()))
        .sum::<f64>();
    Ok(HttpResponse::Ok()
        .insert_header(("Cache-Control", "no-store"))
        .json(json!({
            "data": {
                "cycle": {"id": cycle.id, "title": cycle.display_title},
                "options": eligible_options,
                "savedChoices": saved_choices,
                "credits": {
                    "base": base_credits,
                    "eligibleElectives": eligible_credits,
                    "selectedElectives": selected_credits,
                    "projectedTotal": base_credits + selected_credits,
                    "minimumTarget": decimal_to_f64(&cycle.minimum_target_credits)?
                },
                "selectionOpen": cycle.status == "OPEN"
                    && cycle.opens_at <= Utc::now() && Utc::now() < cycle.closes_at
            }
        })))
}

async fn selection(
    request: HttpRequest,
    state: web::Data<AppState>,
    cycle_id: web::Path<Uuid>,
) -> Result<HttpResponse, ApiError> {
    let session = require_student_session(&request, &state).await?;
    let profile = student_profile(&state, &session.student_id).await?;
    let cycle = load_student_cycle(&state, cycle_id.into_inner(), &profile).await?;
    let submission = sqlx::query(
        "SELECT id, state, revision, computed_credit_totals, current_policy_version,
                current_candidate_version
         FROM app.elective_portal_student_submission
         WHERE cycle_id = $1 AND student_id = $2",
    )
    .bind(cycle.id)
    .bind(&session.student_id)
    .fetch_optional(&state.postgres)
    .await?;
    let Some(submission) = submission else {
        return Ok(HttpResponse::Ok().json(json!({"data": {"state": "NONE", "courses": []}})));
    };
    let submission_id: Uuid = submission.try_get("id").map_err(|_| ApiError::Internal)?;
    let revision: i32 = submission.try_get("revision").map_err(|_| ApiError::Internal)?;
    let items = sqlx::query(
        "SELECT course_code, course_title, credits, department, category
         FROM app.elective_portal_submission_item
         WHERE submission_id = $1 AND revision = $2
         ORDER BY course_code",
    )
    .bind(submission_id)
    .bind(revision)
    .fetch_all(&state.postgres)
    .await?;
    let courses = items
        .iter()
        .map(|row| {
            Ok(json!({
                "courseCode": row.try_get::<String, _>("course_code").map_err(|_| ApiError::Internal)?,
                "courseTitle": row.try_get::<Option<String>, _>("course_title").map_err(|_| ApiError::Internal)?,
                "credits": decimal_to_f64(&row.try_get::<sqlx::types::BigDecimal, _>("credits").map_err(|_| ApiError::Internal)?)?,
                "department": row.try_get::<Option<String>, _>("department").map_err(|_| ApiError::Internal)?,
                "category": row.try_get::<Option<String>, _>("category").map_err(|_| ApiError::Internal)?
            }))
        })
        .collect::<Result<Vec<_>, ApiError>>()?;
    Ok(HttpResponse::Ok().json(json!({
        "data": {
            "state": submission.try_get::<String, _>("state").map_err(|_| ApiError::Internal)?,
            "revision": revision,
            "credits": submission.try_get::<serde_json::Value, _>("computed_credit_totals").map_err(|_| ApiError::Internal)?,
            "courses": courses
        }
    })))
}

async fn save_draft(
    request: HttpRequest,
    state: web::Data<AppState>,
    cycle_id: web::Path<Uuid>,
    body: web::Json<SelectionRequest>,
) -> Result<HttpResponse, ApiError> {
    require_same_origin(&request, &state)?;
    let session = require_student_session(&request, &state).await?;
    let key = idempotency_key(&request)?;
    persist_selection(&state, &session, cycle_id.into_inner(), &body.course_codes, false, key).await
}

async fn submit(
    request: HttpRequest,
    state: web::Data<AppState>,
    cycle_id: web::Path<Uuid>,
    body: web::Json<SelectionRequest>,
) -> Result<HttpResponse, ApiError> {
    require_same_origin(&request, &state)?;
    let session = require_student_session(&request, &state).await?;
    let key = idempotency_key(&request)?;
    persist_selection(&state, &session, cycle_id.into_inner(), &body.course_codes, true, key).await
}

async fn persist_selection(
    state: &AppState,
    session: &StudentSession,
    cycle_id: Uuid,
    course_codes: &[String],
    submit: bool,
    idempotency_key: &str,
) -> Result<HttpResponse, ApiError> {
    if course_codes.len() > 100 {
        return Err(ApiError::Validation("Select no more than 100 courses."));
    }
    let normalized = course_codes
        .iter()
        .map(|code| normalize_course_code(code))
        .collect::<Vec<_>>();
    if normalized.iter().any(|code| code.is_empty() || code.len() > 64) {
        return Err(ApiError::Validation("Choose valid course codes."));
    }
    let mut canonical_codes = normalized.clone();
    canonical_codes.sort();
    let request_hash = Sha256::digest(
        serde_json::to_vec(&json!({
            "cycleId": cycle_id,
            "courseCodes": canonical_codes,
            "submit": submit
        }))
        .map_err(|_| ApiError::Internal)?,
    );
    let mut transaction = state.postgres.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL SERIALIZABLE")
        .execute(&mut *transaction)
        .await?;
    let scope = format!("student-cycle-selection:{cycle_id}");
    sqlx::query(
        "DELETE FROM app.elective_portal_idempotency
         WHERE scope = $1 AND actor_type = 'STUDENT' AND actor_key = $2
           AND idempotency_key = $3 AND expires_at <= now()",
    )
    .bind(&scope)
    .bind(&session.student_id)
    .bind(idempotency_key)
    .execute(&mut *transaction)
    .await?;
    sqlx::query(
        "INSERT INTO app.elective_portal_idempotency
           (id, scope, actor_type, actor_key, idempotency_key, request_hash, expires_at)
         VALUES ($1, $2, 'STUDENT', $3, $4, $5, now() + interval '1 day')
         ON CONFLICT (scope, actor_type, actor_key, idempotency_key) DO NOTHING",
    )
    .bind(Uuid::new_v4())
    .bind(&scope)
    .bind(&session.student_id)
    .bind(idempotency_key)
    .bind(request_hash.as_slice())
    .execute(&mut *transaction)
    .await?;
    let idempotency = sqlx::query(
        "SELECT request_hash, state, response_payload
         FROM app.elective_portal_idempotency
         WHERE scope = $1 AND actor_type = 'STUDENT' AND actor_key = $2
           AND idempotency_key = $3 FOR UPDATE",
    )
    .bind(&scope)
    .bind(&session.student_id)
    .bind(idempotency_key)
    .fetch_one(&mut *transaction)
    .await?;
    let saved_hash: Vec<u8> = idempotency
        .try_get("request_hash")
        .map_err(|_| ApiError::Internal)?;
    if saved_hash.as_slice() != request_hash.as_slice() {
        return Err(ApiError::Conflict(
            "This idempotency key was already used for a different request.",
        ));
    }
    let idempotency_state: String = idempotency
        .try_get("state")
        .map_err(|_| ApiError::Internal)?;
    if idempotency_state == "COMPLETED" {
        let payload: serde_json::Value = idempotency
            .try_get("response_payload")
            .map_err(|_| ApiError::Internal)?;
        transaction.commit().await?;
        return Ok(HttpResponse::Ok()
            .insert_header(("Cache-Control", "no-store"))
            .json(payload));
    }
    let profile = student_profile(&state, &session.student_id).await?;
    let cycle = load_student_cycle_tx(&mut transaction, cycle_id, &profile, true).await?;
    if cycle.status != "OPEN"
        || !cycle_is_open(true, cycle.opens_at, cycle.closes_at, Utc::now())
    {
        return Err(ApiError::Conflict("This cycle is not open for changes."));
    }
    let (base_credits, options) =
        load_options_tx(&mut transaction, &session.student_id, &cycle, &profile).await?;
    let eligible = options
        .iter()
        .filter_map(|option| option.get("courseCode").and_then(|value| value.as_str()))
        .map(normalize_course_code)
        .collect::<std::collections::HashSet<_>>();
    if normalized.iter().any(|code| !eligible.contains(code)) {
        return Err(ApiError::Conflict(
            "One or more selected courses are no longer eligible.",
        ));
    }
    let selected = normalized.iter().cloned().collect::<std::collections::HashSet<_>>();
    validate_group_rules(&cycle.group_rules, &options, &selected, submit)?;
    let selected_credits = options
        .iter()
        .filter(|option| {
            option
                .get("courseCode")
                .and_then(|value| value.as_str())
                .is_some_and(|code| selected.contains(&normalize_course_code(code)))
        })
        .filter_map(|option| option.get("credits").and_then(|value| value.as_f64()))
        .sum::<f64>();
    let minimum = decimal_to_f64(&cycle.minimum_target_credits)?;
    let codes = normalized.iter().map(|value| value.to_string()).collect::<Vec<_>>();
    validate_selection_set(
        &codes,
        cycle
            .maximum_elective_count
            .and_then(|value| usize::try_from(value).ok()),
        base_credits + selected_credits,
        if submit { minimum } else { 0.0 },
    )
    .map_err(ApiError::Validation)?;

    let existing = sqlx::query(
        "SELECT id, state, revision FROM app.elective_portal_student_submission
         WHERE cycle_id = $1 AND student_id = $2 FOR UPDATE",
    )
    .bind(cycle.id)
    .bind(&session.student_id)
    .fetch_optional(&mut *transaction)
    .await?;
    let (submission_id, revision, current_state) = if let Some(row) = existing {
        let current_state: String = row.try_get("state").map_err(|_| ApiError::Internal)?;
        if submit
            && !matches!(
                current_state.as_str(),
                "DRAFT" | "REOPENED" | "SUBMITTED" | "INVALIDATED"
            )
        {
            return Err(ApiError::Conflict("This selection cannot be submitted."));
        }
        if !submit
            && !matches!(
                current_state.as_str(),
                "DRAFT" | "REOPENED" | "SUBMITTED" | "INVALIDATED"
            )
        {
            return Err(ApiError::Conflict("This selection cannot be changed."));
        }
        (
            row.try_get::<Uuid, _>("id").map_err(|_| ApiError::Internal)?,
            row.try_get::<i32, _>("revision").map_err(|_| ApiError::Internal)? + 1,
            current_state,
        )
    } else {
        if submit {
            (Uuid::new_v4(), 1, "DRAFT".to_string())
        } else {
            (Uuid::new_v4(), 1, "DRAFT".to_string())
        }
    };
    let new_state = if submit { "SUBMITTED" } else { "DRAFT" };
    let totals = json!({
        "baseCredits": base_credits,
        "selectedElectiveCredits": selected_credits,
        "projectedTotalCredits": base_credits + selected_credits,
        "minimumTargetCredits": minimum
    });
    sqlx::query(
        "INSERT INTO app.elective_portal_student_submission
           (id, cycle_id, student_id, state, revision, current_policy_version,
            current_candidate_version, computed_credit_totals, submitted_at, submitted_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CASE WHEN $4 = 'SUBMITTED' THEN now() END,
                 CASE WHEN $4 = 'SUBMITTED' THEN $3 END)
         ON CONFLICT (cycle_id, student_id)
         DO UPDATE SET state = EXCLUDED.state, revision = EXCLUDED.revision,
           current_policy_version = EXCLUDED.current_policy_version,
           current_candidate_version = EXCLUDED.current_candidate_version,
           computed_credit_totals = EXCLUDED.computed_credit_totals,
           submitted_at = EXCLUDED.submitted_at, submitted_by = EXCLUDED.submitted_by,
           updated_at = now(), row_version = app.elective_portal_student_submission.row_version + 1",
    )
    .bind(submission_id)
    .bind(cycle.id)
    .bind(&session.student_id)
    .bind(new_state)
    .bind(revision)
    .bind(cycle.policy_version)
    .bind(cycle.candidate_version)
    .bind(&totals)
    .execute(&mut *transaction)
    .await?;

    sqlx::query(
        "UPDATE app.plan_allocation a SET status = 'ELIGIBLE', selection_id = NULL,
           updated_at = now()
         WHERE a.cycle_id = $1 AND a.student_id = $2 AND a.alloc_class = 'ELECTIVE'
           AND a.status = 'SELECTED' AND a.locked = false
           AND a.batch = $3 AND a.semester_norm = $4
           AND a.academic_year = $5
           AND ($6::text IS NULL OR a.department = $6)
           AND EXISTS (
             SELECT 1 FROM app.plan_course_decision d
             WHERE d.cycle_id = a.cycle_id AND d.batch = a.batch
               AND d.semester_norm = a.semester_norm
               AND upper(btrim(d.course_code)) = upper(btrim(a.course_code))
               AND d.decision = 'ACTIVE'
           )",
    )
    .bind(cycle.planning_cycle_id)
    .bind(&session.student_id)
    .bind(&cycle.batch)
    .bind(&cycle.semester_norm)
    .bind(&cycle.academic_year)
    .bind(&cycle.department)
    .execute(&mut *transaction)
    .await?;

    for code in &normalized {
        let allocation_ids: Vec<i64> = sqlx::query_scalar(
            "UPDATE app.plan_allocation a SET status = 'SELECTED',
               updated_at = now(), decided_at = now()
             WHERE a.cycle_id = $1 AND a.student_id = $2 AND a.batch = $3
               AND a.semester_norm = $4 AND a.alloc_class = 'ELECTIVE'
               AND a.academic_year = $6
               AND ($7::text IS NULL OR a.department = $7)
               AND a.status = 'ELIGIBLE' AND a.locked = false
               AND upper(btrim(a.course_code)) = $5
               AND EXISTS (
                 SELECT 1 FROM app.plan_course_decision d
                 WHERE d.cycle_id = a.cycle_id AND d.batch = a.batch
                   AND d.semester_norm = a.semester_norm
                   AND upper(btrim(d.course_code)) = upper(btrim(a.course_code))
                   AND d.decision = 'ACTIVE'
               )
             RETURNING a.id",
        )
        .bind(cycle.planning_cycle_id)
        .bind(&session.student_id)
        .bind(&cycle.batch)
        .bind(&cycle.semester_norm)
        .bind(code)
        .bind(&cycle.academic_year)
        .bind(&cycle.department)
        .fetch_all(&mut *transaction)
        .await?;
        if allocation_ids.len() != 1 {
            return Err(ApiError::Conflict(
                "A selected course changed or is ambiguous. Contact the administrator.",
            ));
        }
        let allocation_id = allocation_ids[0];
        let option = options
            .iter()
            .find(|option| {
                option
                    .get("courseCode")
                    .and_then(|value| value.as_str())
                    .is_some_and(|value| normalize_course_code(value) == *code)
            })
            .ok_or(ApiError::Internal)?;
        let snapshot_id = Uuid::parse_str(
            option
                .get("snapshotId")
                .and_then(|value| value.as_str())
                .ok_or(ApiError::Internal)?,
        )
        .map_err(|_| ApiError::Internal)?;
        sqlx::query(
            "INSERT INTO app.elective_portal_submission_item
               (id, submission_id, cycle_id, candidate_snapshot_id, revision,
                candidate_version, source_allocation_id, batch, semester_norm,
                course_code, course_title, credits, department, category, source_type)
             SELECT $1, $2, $3, s.id, $4, s.candidate_version, $5, s.batch,
                    s.semester_norm, s.course_code, s.course_title, s.credits,
                    s.department, s.category, a.source_type
             FROM app.elective_portal_candidate_snapshot s
             JOIN app.plan_allocation a ON a.id = $5
             WHERE s.id = $6 AND s.cycle_id = $3",
        )
        .bind(Uuid::new_v4())
        .bind(submission_id)
        .bind(cycle.id)
        .bind(revision)
        .bind(allocation_id)
        .bind(snapshot_id)
        .execute(&mut *transaction)
        .await?;
    }

    if current_state == "SUBMITTED" && !submit {
        sqlx::query(
            "UPDATE app.elective_portal_student_submission
             SET submitted_at = NULL, submitted_by = NULL WHERE id = $1",
        )
        .bind(submission_id)
        .execute(&mut *transaction)
        .await?;
    }
    sqlx::query(
        "INSERT INTO app.elective_portal_audit_event
           (id, actor_type, actor_key, action, target_type, target_id, cycle_id, metadata)
         VALUES ($1, 'STUDENT', $2, $3, 'SUBMISSION', $4, $5, $6)",
    )
    .bind(Uuid::new_v4())
    .bind(&session.student_id)
    .bind(if submit { "SUBMISSION_SUBMITTED" } else { "DRAFT_SAVED" })
    .bind(submission_id.to_string())
    .bind(cycle.id)
    .bind(json!({"revision": revision, "courseCount": normalized.len()}))
    .execute(&mut *transaction)
    .await?;
    let response_data = json!({
        "data": {
            "submissionId": submission_id,
            "state": new_state,
            "revision": revision,
            "credits": totals
        }
    });
    sqlx::query(
        "UPDATE app.elective_portal_idempotency
         SET state = 'COMPLETED', response_reference = $4, response_payload = $5
         WHERE scope = $1 AND actor_type = 'STUDENT' AND actor_key = $2
           AND idempotency_key = $3 AND state = 'IN_PROGRESS'",
    )
    .bind(&scope)
    .bind(&session.student_id)
    .bind(idempotency_key)
    .bind(submission_id)
    .bind(&response_data)
    .execute(&mut *transaction)
    .await?;
    transaction.commit().await?;
    Ok(HttpResponse::Ok()
        .insert_header(("Cache-Control", "no-store"))
        .json(response_data))
}

async fn receipt(
    request: HttpRequest,
    state: web::Data<AppState>,
    cycle_id: web::Path<Uuid>,
) -> Result<HttpResponse, ApiError> {
    let session = require_student_session(&request, &state).await?;
    let row = sqlx::query(
        "SELECT id, state, revision, submitted_at, computed_credit_totals
         FROM app.elective_portal_student_submission
         WHERE cycle_id = $1 AND student_id = $2",
    )
    .bind(cycle_id.into_inner())
    .bind(session.student_id)
    .fetch_optional(&state.postgres)
    .await?
    .ok_or(ApiError::NotFound("No submission receipt exists for this cycle."))?;
    Ok(HttpResponse::Ok().json(json!({
        "data": {
            "submissionId": row.try_get::<Uuid, _>("id").map_err(|_| ApiError::Internal)?,
            "state": row.try_get::<String, _>("state").map_err(|_| ApiError::Internal)?,
            "revision": row.try_get::<i32, _>("revision").map_err(|_| ApiError::Internal)?,
            "submittedAt": row.try_get::<Option<DateTime<Utc>>, _>("submitted_at").map_err(|_| ApiError::Internal)?,
            "credits": row.try_get::<serde_json::Value, _>("computed_credit_totals").map_err(|_| ApiError::Internal)?
        }
    })))
}

struct StudentProfile {
    batch: String,
    degree: String,
    major: Option<String>,
    secondary_major: Option<String>,
    minor: Option<String>,
}

async fn student_profile(state: &AppState, student_id: &str) -> Result<StudentProfile, ApiError> {
    let rows = sqlx::query(
        "SELECT batch, degree, major, secondary_major, minor
         FROM app.studentsmajorminor WHERE student_id = $1 LIMIT 2",
    )
    .bind(student_id)
    .fetch_all(&state.postgres)
    .await?;
    if rows.len() != 1 {
        return Err(ApiError::Forbidden(
            "Your academic profile is unavailable. Contact the administrator.",
        ));
    }
    Ok(StudentProfile {
        batch: rows[0].try_get("batch").map_err(|_| ApiError::Internal)?,
        degree: rows[0].try_get("degree").map_err(|_| ApiError::Internal)?,
        major: rows[0].try_get("major").map_err(|_| ApiError::Internal)?,
        secondary_major: rows[0]
            .try_get("secondary_major")
            .map_err(|_| ApiError::Internal)?,
        minor: rows[0].try_get("minor").map_err(|_| ApiError::Internal)?,
    })
}

fn profile_program_level(degree: &str) -> Result<&'static str, ApiError> {
    let value = degree.trim().to_ascii_uppercase();
    if value.contains("MSC") || value.contains("M.SC") {
        Ok("MSC")
    } else if value.contains("BDES") || value.contains("B.DES") || value.contains("DESIGN") {
        Ok("BDES")
    } else if value == "PG" || value.contains("POSTGRADUATE") || value.contains("POSTGRAD") {
        Ok("PG")
    } else if value.starts_with('M') {
        Ok("PG")
    } else if value.starts_with('B') {
        Ok("UG")
    } else {
        Err(ApiError::Forbidden(
            "Your program level could not be determined. Contact the administrator.",
        ))
    }
}

async fn load_student_cycle(
    state: &AppState,
    cycle_id: Uuid,
    profile: &StudentProfile,
) -> Result<CycleRow, ApiError> {
    load_cycle(&state.postgres, cycle_id, profile, false).await
}

async fn load_student_cycle_tx(
    transaction: &mut Transaction<'_, Postgres>,
    cycle_id: Uuid,
    profile: &StudentProfile,
    lock: bool,
) -> Result<CycleRow, ApiError> {
    let cycle = load_cycle_tx(transaction, cycle_id, profile, lock).await?;
    if cycle.batch != profile.batch {
        return Err(ApiError::Forbidden("This cycle is not available to your profile."));
    }
    Ok(cycle)
}

async fn load_cycle(
    pool: &sqlx::PgPool,
    cycle_id: Uuid,
    profile: &StudentProfile,
    lock: bool,
) -> Result<CycleRow, ApiError> {
    let _ = lock;
    let program_level = profile_program_level(&profile.degree)?;
    let row = sqlx::query(
        "SELECT c.id, c.planning_cycle_id, c.academic_year, c.semester_norm,
                c.batch, c.program_level, c.department, c.display_title, c.opens_at, c.closes_at,
                c.status, c.candidate_version, c.policy_version, p.id AS policy_id,
                p.minimum_target_credits, p.maximum_elective_count,
                p.credit_basis_statuses, p.group_rules
         FROM app.elective_portal_cycle c
         JOIN app.elective_portal_policy p ON p.cycle_id = c.id
           AND p.version = c.policy_version AND p.status = 'PUBLISHED'
         WHERE c.id = $1 AND c.batch = $2 AND c.program_level = $3
           AND c.status IN ('PUBLISHED', 'OPEN', 'PAUSED', 'CLOSED')
         LIMIT 1",
    )
    .bind(cycle_id)
    .bind(&profile.batch)
    .bind(program_level)
    .fetch_optional(pool)
    .await?
    .ok_or(ApiError::NotFound("Cycle not found or not available to your profile."))?;
    cycle_from_row(&row)
}

async fn load_cycle_tx(
    transaction: &mut Transaction<'_, Postgres>,
    cycle_id: Uuid,
    profile: &StudentProfile,
    lock: bool,
) -> Result<CycleRow, ApiError> {
    let program_level = profile_program_level(&profile.degree)?;
    let lock_clause = if lock { " FOR UPDATE OF c" } else { "" };
    let query = format!(
        "SELECT c.id, c.planning_cycle_id, c.academic_year, c.semester_norm,
                c.batch, c.program_level, c.department, c.status, c.display_title, c.opens_at, c.closes_at,
                c.candidate_version, c.policy_version, p.id AS policy_id,
                p.minimum_target_credits, p.maximum_elective_count,
                p.credit_basis_statuses, p.group_rules
         FROM app.elective_portal_cycle c
         JOIN app.elective_portal_policy p ON p.cycle_id = c.id
           AND p.version = c.policy_version AND p.status = 'PUBLISHED'
         WHERE c.id = $1 AND c.batch = $2 AND c.program_level = $3
           AND c.status IN ('PUBLISHED', 'OPEN', 'PAUSED', 'CLOSED'){lock_clause}"
    );
    let row = sqlx::query(&query)
        .bind(cycle_id)
        .bind(&profile.batch)
        .bind(program_level)
        .fetch_optional(&mut **transaction)
        .await?
        .ok_or(ApiError::NotFound("Cycle not found or not available to your profile."))?;
    cycle_from_row(&row)
}

fn cycle_from_row(row: &sqlx::postgres::PgRow) -> Result<CycleRow, ApiError> {
    Ok(CycleRow {
        id: row.try_get("id").map_err(|_| ApiError::Internal)?,
        planning_cycle_id: row.try_get("planning_cycle_id").map_err(|_| ApiError::Internal)?,
        academic_year: row.try_get("academic_year").map_err(|_| ApiError::Internal)?,
        semester_norm: row.try_get("semester_norm").map_err(|_| ApiError::Internal)?,
        batch: row.try_get("batch").map_err(|_| ApiError::Internal)?,
        program_level: row.try_get("program_level").map_err(|_| ApiError::Internal)?,
        department: row.try_get("department").map_err(|_| ApiError::Internal)?,
        status: row.try_get("status").map_err(|_| ApiError::Internal)?,
        display_title: row.try_get("display_title").map_err(|_| ApiError::Internal)?,
        opens_at: row.try_get("opens_at").map_err(|_| ApiError::Internal)?,
        closes_at: row.try_get("closes_at").map_err(|_| ApiError::Internal)?,
        candidate_version: row.try_get("candidate_version").map_err(|_| ApiError::Internal)?,
        policy_version: row.try_get("policy_version").map_err(|_| ApiError::Internal)?,
        policy_id: row.try_get("policy_id").map_err(|_| ApiError::Internal)?,
        minimum_target_credits: row
            .try_get("minimum_target_credits")
            .map_err(|_| ApiError::Internal)?,
        maximum_elective_count: row
            .try_get("maximum_elective_count")
            .map_err(|_| ApiError::Internal)?,
        credit_basis_statuses: row
            .try_get("credit_basis_statuses")
            .map_err(|_| ApiError::Internal)?,
        group_rules: row.try_get("group_rules").map_err(|_| ApiError::Internal)?,
    })
}

async fn load_options(
    state: &AppState,
    student_id: &str,
    cycle: &CycleRow,
    profile: &StudentProfile,
) -> Result<(f64, Vec<serde_json::Value>), ApiError> {
    let mut transaction = state.postgres.begin().await?;
    let result = load_options_tx(&mut transaction, student_id, cycle, profile).await?;
    transaction.commit().await?;
    Ok(result)
}

async fn load_options_tx(
    transaction: &mut Transaction<'_, Postgres>,
    student_id: &str,
    cycle: &CycleRow,
    profile: &StudentProfile,
) -> Result<(f64, Vec<serde_json::Value>), ApiError> {
    let base_rows = sqlx::query(
        "SELECT credits FROM app.plan_allocation
         WHERE cycle_id = $1 AND student_id = $2 AND batch = $3
           AND semester_norm = $4 AND alloc_class = 'CORE'
           AND status = ANY($5::text[]) AND academic_year = $6",
    )
    .bind(cycle.planning_cycle_id)
    .bind(student_id)
    .bind(&cycle.batch)
    .bind(&cycle.semester_norm)
    .bind(&cycle.credit_basis_statuses)
    .bind(&cycle.academic_year)
    .fetch_all(&mut **transaction)
    .await?;
    let mut base_credits = 0.0;
    for row in base_rows {
        let value: Option<String> = row.try_get("credits").map_err(|_| ApiError::Internal)?;
        let Some(value) = value else {
            return Err(ApiError::Unavailable);
        };
        let parsed = value.parse::<f64>().map_err(|_| ApiError::Unavailable)?;
        if !parsed.is_finite() || parsed < 0.0 {
            return Err(ApiError::Unavailable);
        }
        base_credits += parsed;
    }

    let candidate_rows = sqlx::query(
        "SELECT s.id AS snapshot_id, s.course_code, s.course_title, s.credits,
                s.department, s.category, a.source_type, a.status AS allocation_status,
                d.decision
         FROM app.plan_allocation a
         JOIN app.elective_portal_candidate_snapshot s
           ON s.cycle_id = $1 AND s.candidate_version = $2
          AND s.batch = a.batch AND s.semester_norm = a.semester_norm
          AND upper(btrim(s.course_code)) = upper(btrim(a.course_code))
          AND COALESCE(s.department, '') = COALESCE(a.department, '')
         LEFT JOIN app.plan_course_decision d
           ON d.cycle_id = a.cycle_id AND d.batch = a.batch
          AND d.semester_norm = a.semester_norm
          AND upper(btrim(d.course_code)) = upper(btrim(a.course_code))
         WHERE a.cycle_id = $3 AND a.student_id = $4 AND a.batch = $5
           AND a.semester_norm = $6 AND a.academic_year = $7
           AND a.alloc_class = 'ELECTIVE'
           AND ($8::text IS NULL OR a.department = $8)
           AND a.locked = false
           AND a.status IN ('ELIGIBLE', 'SELECTED')
         ORDER BY a.course_code",
    )
    .bind(cycle.id)
    .bind(cycle.candidate_version)
    .bind(cycle.planning_cycle_id)
    .bind(student_id)
    .bind(&cycle.batch)
    .bind(&cycle.semester_norm)
    .bind(&cycle.academic_year)
    .fetch_all(&mut **transaction)
    .await?;

    let mut options = Vec::new();
    for row in candidate_rows {
        let allocation_status: String = row
            .try_get("allocation_status")
            .map_err(|_| ApiError::Internal)?;
        let decision: Option<String> = row.try_get("decision").map_err(|_| ApiError::Internal)?;
        if decision.as_deref() != Some("ACTIVE") {
            if decision.is_none() && allocation_status == "ELIGIBLE" {
                record_missing_decision(
                    transaction,
                    cycle.planning_cycle_id,
                    &cycle.batch,
                    &cycle.semester_norm,
                    row.try_get("course_code").map_err(|_| ApiError::Internal)?,
                )
                .await?;
            }
            continue;
        }
        let source_type: String = row.try_get("source_type").map_err(|_| ApiError::Internal)?;
        if !profile_matches_source_type(profile, &source_type) {
            continue;
        }
        let credits: sqlx::types::BigDecimal =
            row.try_get("credits").map_err(|_| ApiError::Internal)?;
        let credits = decimal_to_f64(&credits)?;
        options.push(json!({
            "snapshotId": row.try_get::<Uuid, _>("snapshot_id").map_err(|_| ApiError::Internal)?.to_string(),
            "courseCode": row.try_get::<String, _>("course_code").map_err(|_| ApiError::Internal)?,
            "courseTitle": row.try_get::<Option<String>, _>("course_title").map_err(|_| ApiError::Internal)?,
            "credits": credits,
            "department": row.try_get::<Option<String>, _>("department").map_err(|_| ApiError::Internal)?,
            "category": row.try_get::<Option<String>, _>("category").map_err(|_| ApiError::Internal)?,
            "sourceType": source_type,
            "alreadySelected": allocation_status == "SELECTED"
        }));
    }
    let _ = profile;
    Ok((base_credits, options))
}

fn normalize_course_code(code: &str) -> String {
    code.trim().to_ascii_uppercase()
}

fn idempotency_key(request: &HttpRequest) -> Result<&str, ApiError> {
    let value = request
        .headers()
        .get("idempotency-key")
        .and_then(|header| header.to_str().ok())
        .ok_or(ApiError::BadRequest("An idempotency key is required."))?;
    if !(16..=128).contains(&value.len())
        || !value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.'))
    {
        return Err(ApiError::BadRequest("The idempotency key is invalid."));
    }
    Ok(value)
}

fn validate_group_rules(
    rules_value: &serde_json::Value,
    options: &[serde_json::Value],
    selected: &std::collections::HashSet<String>,
    require_minimums: bool,
) -> Result<(), ApiError> {
    #[derive(Deserialize)]
    #[serde(deny_unknown_fields, rename_all = "camelCase")]
    struct GroupRule {
        min_count: Option<usize>,
        max_count: Option<usize>,
    }

    let rules: std::collections::BTreeMap<String, GroupRule> =
        serde_json::from_value(rules_value.clone()).map_err(|_| ApiError::Internal)?;
    for (tag, rule) in rules {
        let matching_options = options
            .iter()
            .filter(|option| {
                ["category", "attribute"].iter().any(|field| {
                    option
                        .get(*field)
                        .and_then(|value| value.as_str())
                        .is_some_and(|value| value.eq_ignore_ascii_case(&tag))
                })
            })
            .collect::<Vec<_>>();
        let selected_count = matching_options
            .iter()
            .filter(|option| {
                option
                    .get("courseCode")
                    .and_then(|value| value.as_str())
                    .is_some_and(|code| selected.contains(&normalize_course_code(code)))
            })
            .count();
        if rule.max_count.is_some_and(|maximum| selected_count > maximum) {
            return Err(ApiError::Validation(
                "Selection exceeds a configured elective group limit.",
            ));
        }
        if let Some(minimum) = rule.min_count.filter(|_| require_minimums) {
            if matching_options.len() < minimum {
                return Err(ApiError::Validation(
                    "There are not enough eligible courses to meet a configured group requirement.",
                ));
            }
            if selected_count < minimum {
                return Err(ApiError::Validation(
                    "Selection does not meet a configured elective group requirement.",
                ));
            }
        }
    }
    Ok(())
}

fn decimal_to_f64(value: &sqlx::types::BigDecimal) -> Result<f64, ApiError> {
    use std::str::FromStr;
    let parsed = f64::from_str(&value.to_string()).map_err(|_| ApiError::Internal)?;
    if !parsed.is_finite() || parsed < 0.0 {
        return Err(ApiError::Internal);
    }
    Ok(parsed)
}

fn profile_matches_source_type(profile: &StudentProfile, source_type: &str) -> bool {
    match source_type {
        "MAJOR" => profile.major.as_deref().is_some_and(|value| !value.trim().is_empty()),
        "SECONDARY_MAJOR" => profile
            .secondary_major
            .as_deref()
            .is_some_and(|value| !value.trim().is_empty()),
        "MINOR" => profile.minor.as_deref().is_some_and(|value| !value.trim().is_empty()),
        "BATCH_WIDE" => true,
        _ => false,
    }
}

async fn record_missing_decision(
    transaction: &mut Transaction<'_, Postgres>,
    planning_cycle_id: i32,
    batch: &str,
    semester: &str,
    course_code: String,
) -> Result<(), ApiError> {
    sqlx::query(
        "INSERT INTO app.elective_portal_course_resolution
           (id, planning_cycle_id, batch, semester_norm, course_code, issue_code)
         VALUES ($1, $2, $3, $4, $5, 'MISSING_COURSE_DECISION')
         ON CONFLICT (planning_cycle_id, batch, semester_norm, course_code, issue_code)
         DO UPDATE SET last_seen_at = now(), status =
           CASE WHEN app.elective_portal_course_resolution.status = 'RESOLVED'
             THEN 'OPEN' ELSE app.elective_portal_course_resolution.status END",
    )
    .bind(Uuid::new_v4())
    .bind(planning_cycle_id)
    .bind(batch)
    .bind(semester)
    .bind(course_code)
    .execute(&mut **transaction)
    .await?;
    Ok(())
}
