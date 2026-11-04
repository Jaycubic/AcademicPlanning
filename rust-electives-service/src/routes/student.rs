use actix_web::{web, HttpRequest, Scope, HttpResponse};
use chrono::{DateTime, Utc};
use serde::Deserialize;
use serde_json::{json, Value};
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
        // List published/open selection windows visible to the authenticated student
        .route("/selection-windows", web::get().to(list_selection_windows))
        .route("/cycles", web::get().to(list_selection_windows))
        // Options and selection keyed by existing plan_cycle.id + semester_norm
        .route(
            "/planning-cycles/{planning_cycle_id}/terms/{semester_norm}/options",
            web::get().to(options),
        )
        .route(
            "/planning-cycles/{planning_cycle_id}/terms/{semester_norm}/selection",
            web::get().to(selection),
        )
        .route(
            "/planning-cycles/{planning_cycle_id}/terms/{semester_norm}/draft",
            web::put().to(save_draft),
        )
        .route(
            "/planning-cycles/{planning_cycle_id}/terms/{semester_norm}/submit",
            web::post().to(submit),
        )
        .route(
            "/planning-cycles/{planning_cycle_id}/terms/{semester_norm}/receipt",
            web::get().to(receipt),
        )
}

// ── Request/response types ────────────────────────────────────────────────────

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SelectionRequest {
    course_codes: Vec<String>,
}

/// Path extractor for planning cycle + term routes.
#[derive(Deserialize)]
struct CycleTerm {
    planning_cycle_id: i32,
    semester_norm: String,
}

/// In-memory view of a selection window configuration needed for student ops.
struct SelectionWindow {
    planning_cycle_id: i32,
    /// Effective semester for this window (from target_terms or the student's own row).
    semester_norm: String,
    status: String,
    opens_at: DateTime<Utc>,
    closes_at: DateTime<Utc>,
    target_mode: String,
    target_batches: Vec<String>,
    target_students: Vec<String>,
    minimum_target_credits: f64,
    maximum_target_credits: f64,
    maximum_elective_count: Option<i32>,
    credit_basis_statuses: Vec<String>,
    group_rules: serde_json::Value,
}

struct StudentProfile {
    batch: String,
    major: Option<String>,
    secondary_major: Option<String>,
    minor: Option<String>,
}

// ── Profile helpers ───────────────────────────────────────────────────────────

async fn student_profile(state: &AppState, student_id: &str) -> Result<StudentProfile, ApiError> {
    let rows = sqlx::query(
        "SELECT batch, major, secondary_major, minor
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
        major: rows[0].try_get("major").map_err(|_| ApiError::Internal)?,
        secondary_major: rows[0]
            .try_get("secondary_major")
            .map_err(|_| ApiError::Internal)?,
        minor: rows[0].try_get("minor").map_err(|_| ApiError::Internal)?,
    })
}

fn profile_matches_source_type(profile: &StudentProfile, source_type: &str) -> bool {
    match source_type {
        "MAJOR" => profile.major.as_deref().is_some_and(|v| !v.trim().is_empty()),
        "SECONDARY_MAJOR" => profile
            .secondary_major
            .as_deref()
            .is_some_and(|v| !v.trim().is_empty()),
        "MINOR" => profile.minor.as_deref().is_some_and(|v| !v.trim().is_empty()),
        "BATCH_WIDE" => true,
        _ => false,
    }
}

fn normalize_credit_scope(value: &str) -> String {
    value.split_whitespace().collect::<Vec<_>>().join(" ").to_uppercase()
}

fn normalize_credit_batch(value: &str) -> String {
    value
        .split_whitespace()
        .collect::<Vec<_>>()
        .join("")
        .to_uppercase()
}

fn normalize_declared_area(value: &str) -> Option<String> {
    let value = normalize_credit_scope(value);
    if matches!(
        value.as_str(),
        "" | "UNDECLARED" | "UNDECLARED MINOR" | "UNDECLARED MAJOR" | "OPEN" | "N/A" | "NONE" | "NULL" | "-"
    ) {
        None
    } else {
        Some(value)
    }
}

fn range_from_value(value: &Value) -> Option<(f64, f64)> {
    let minimum = value.get("minimum_credits")?.as_f64()?;
    let maximum = value.get("maximum_credits")?.as_f64()?;
    if minimum.is_finite()
        && maximum.is_finite()
        && minimum >= 0.0
        && maximum >= minimum
        && maximum <= 999.0
    {
        Some((minimum, maximum))
    } else {
        None
    }
}

fn resolve_credit_range(
    policies: &Value,
    profile: &StudentProfile,
    student_id: &str,
) -> (f64, f64) {
    let student_key = student_id.trim().to_uppercase();
    let student_rule = policies
        .get("students")
        .and_then(Value::as_object)
        .and_then(|rules| {
            rules
                .iter()
                .find(|(key, _)| key.trim().eq_ignore_ascii_case(&student_key))
                .map(|(_, value)| value)
        });
    if let Some(range) = student_rule.and_then(range_from_value) {
        return range;
    }

    if let (Some(major), Some(minor)) = (
        profile.major.as_deref().and_then(normalize_declared_area),
        profile.minor.as_deref().and_then(normalize_declared_area),
    ) {
        let area_rule = policies
            .get("major_minor")
            .and_then(Value::as_array)
            .and_then(|rules| {
                rules.iter().find(|rule| {
                    rule.get("major")
                        .and_then(Value::as_str)
                        .and_then(normalize_declared_area)
                        .is_some_and(|value| value == major)
                        && rule
                            .get("minor")
                            .and_then(Value::as_str)
                            .and_then(normalize_declared_area)
                            .is_some_and(|value| value == minor)
                })
            });
        if let Some(range) = area_rule.and_then(range_from_value) {
            return range;
        }
    }

    let batch = normalize_credit_batch(&profile.batch);
    let batch_rule = policies
        .get("batches")
        .and_then(Value::as_object)
        .and_then(|rules| {
            rules
                .iter()
                .find(|(key, _)| normalize_credit_batch(key) == batch)
                .map(|(_, value)| value)
        });
    if let Some(range) = batch_rule.and_then(range_from_value) {
        return range;
    }

    policies
        .get("default")
        .and_then(range_from_value)
        .unwrap_or((18.0, 21.0))
}

// ── Selection-window loader ───────────────────────────────────────────────────

/// Load the plan_elective_selection_config for a planning cycle and verify the
/// student is in the target audience. Returns the window if visible, NotFound otherwise.
async fn load_window_for_student(
    state: &AppState,
    planning_cycle_id: i32,
    semester_norm: &str,
    profile: &StudentProfile,
    student_id: &str,
) -> Result<SelectionWindow, ApiError> {
    let row = sqlx::query(
        "SELECT esc.planning_cycle_id, esc.status, esc.opens_at, esc.closes_at,
                esc.target_mode, esc.target_batches, esc.target_students,
                esc.target_terms, esc.credit_range_policies,
                esc.maximum_elective_count, esc.group_rules
         FROM app.plan_elective_selection_config esc
         WHERE esc.planning_cycle_id = $1
           AND esc.status IN ('PUBLISHED', 'OPEN', 'PAUSED', 'CLOSED')
         LIMIT 1",
    )
    .bind(planning_cycle_id)
    .fetch_optional(&state.postgres)
    .await?
    .ok_or(ApiError::NotFound(
        "No published selection window found for this planning cycle.",
    ))?;

    let target_mode: String = row.try_get("target_mode").map_err(|_| ApiError::Internal)?;
    let target_batches: Vec<String> = row
        .try_get("target_batches")
        .map_err(|_| ApiError::Internal)?;
    let target_students: Vec<String> = row
        .try_get("target_students")
        .map_err(|_| ApiError::Internal)?;
    let target_terms: Vec<String> = row
        .try_get("target_terms")
        .map_err(|_| ApiError::Internal)?;

    // Verify student is in audience
    let profile_batch_norm = profile.batch.replace(' ', "").to_ascii_uppercase();
    let in_audience = match target_mode.as_str() {
        "ALL" => true,
        "BATCHES" => target_batches.iter().any(|b| {
            b.eq_ignore_ascii_case(&profile.batch)
                || b.replace(' ', "").to_ascii_uppercase() == profile_batch_norm
        }),
        "STUDENTS" => target_students.iter().any(|s| s.trim().eq_ignore_ascii_case(student_id.trim())),
        _ => false,
    };
    if !in_audience {
        return Err(ApiError::NotFound(
            "No published selection window found for this planning cycle.",
        ));
    }

    // Validate the requested semester is within the window's configured terms
    if !target_terms.is_empty() && !target_terms.iter().any(|t| t.trim().eq_ignore_ascii_case(semester_norm.trim())) {
        return Err(ApiError::NotFound(
            "This semester is not included in the selection window.",
        ));
    }

    let policies: Value = row
        .try_get("credit_range_policies")
        .map_err(|_| ApiError::Internal)?;
    let (minimum_target_credits, maximum_target_credits) =
        resolve_credit_range(&policies, profile, student_id);

    Ok(SelectionWindow {
        planning_cycle_id,
        semester_norm: semester_norm.to_owned(),
        status: row.try_get("status").map_err(|_| ApiError::Internal)?,
        opens_at: row.try_get("opens_at").map_err(|_| ApiError::Internal)?,
        closes_at: row.try_get("closes_at").map_err(|_| ApiError::Internal)?,
        target_mode,
        target_batches,
        target_students,
        minimum_target_credits,
        maximum_target_credits,
        maximum_elective_count: row
            .try_get("maximum_elective_count")
            .map_err(|_| ApiError::Internal)?,
        credit_basis_statuses: vec!["ALLOCATED".to_owned(), "FORCED".to_owned()],
        group_rules: row.try_get("group_rules").map_err(|_| ApiError::Internal)?,
    })
}

/// Same as load_window_for_student but acquires a row lock for write transactions.
async fn load_window_for_student_tx(
    transaction: &mut Transaction<'_, Postgres>,
    planning_cycle_id: i32,
    semester_norm: &str,
    profile: &StudentProfile,
    student_id: &str,
) -> Result<SelectionWindow, ApiError> {
    let row = sqlx::query(
        "SELECT esc.planning_cycle_id, esc.status, esc.opens_at, esc.closes_at,
                esc.target_mode, esc.target_batches, esc.target_students,
                esc.target_terms, esc.credit_range_policies,
                esc.maximum_elective_count, esc.group_rules
         FROM app.plan_elective_selection_config esc
         WHERE esc.planning_cycle_id = $1
           AND esc.status IN ('PUBLISHED', 'OPEN', 'PAUSED', 'CLOSED')
         FOR UPDATE",
    )
    .bind(planning_cycle_id)
    .fetch_optional(&mut **transaction)
    .await?
    .ok_or(ApiError::NotFound(
        "No published selection window found for this planning cycle.",
    ))?;

    let target_mode: String = row.try_get("target_mode").map_err(|_| ApiError::Internal)?;
    let target_batches: Vec<String> = row
        .try_get("target_batches")
        .map_err(|_| ApiError::Internal)?;
    let target_students: Vec<String> = row
        .try_get("target_students")
        .map_err(|_| ApiError::Internal)?;
    let target_terms: Vec<String> = row
        .try_get("target_terms")
        .map_err(|_| ApiError::Internal)?;

    // Verify student is in audience
    let profile_batch_norm = profile.batch.replace(' ', "").to_ascii_uppercase();
    let in_audience = match target_mode.as_str() {
        "ALL" => true,
        "BATCHES" => target_batches.iter().any(|b| {
            b.eq_ignore_ascii_case(&profile.batch)
                || b.replace(' ', "").to_ascii_uppercase() == profile_batch_norm
        }),
        "STUDENTS" => target_students.iter().any(|s| s.trim().eq_ignore_ascii_case(student_id.trim())),
        _ => false,
    };
    if !in_audience {
        return Err(ApiError::NotFound(
            "No published selection window found for this planning cycle.",
        ));
    }

    if !target_terms.is_empty() && !target_terms.iter().any(|t| t.trim().eq_ignore_ascii_case(semester_norm.trim())) {
        return Err(ApiError::NotFound(
            "This semester is not included in the selection window.",
        ));
    }

    let policies: Value = row
        .try_get("credit_range_policies")
        .map_err(|_| ApiError::Internal)?;
    let (minimum_target_credits, maximum_target_credits) =
        resolve_credit_range(&policies, profile, student_id);

    Ok(SelectionWindow {
        planning_cycle_id,
        semester_norm: semester_norm.to_owned(),
        status: row.try_get("status").map_err(|_| ApiError::Internal)?,
        opens_at: row.try_get("opens_at").map_err(|_| ApiError::Internal)?,
        closes_at: row.try_get("closes_at").map_err(|_| ApiError::Internal)?,
        target_mode,
        target_batches,
        target_students,
        minimum_target_credits,
        maximum_target_credits,
        maximum_elective_count: row
            .try_get("maximum_elective_count")
            .map_err(|_| ApiError::Internal)?,
        credit_basis_statuses: vec!["ALLOCATED".to_owned(), "FORCED".to_owned()],
        group_rules: row.try_get("group_rules").map_err(|_| ApiError::Internal)?,
    })
}

// ── Option loader — live plan_allocation join, no snapshot dependency ─────────

/// Returns (base_credits, options_list).
/// Options come directly from plan_allocation + plan_course_decision; no candidate
/// snapshot is required or consulted (the snapshot is append-only history).
async fn load_options_tx(
    transaction: &mut Transaction<'_, Postgres>,
    student_id: &str,
    window: &SelectionWindow,
    profile: &StudentProfile,
) -> Result<(f64, Vec<serde_json::Value>), ApiError> {
    // Base (CORE) credits for this student / cycle / semester
    let base_rows = sqlx::query(
        "SELECT credits FROM app.plan_allocation
         WHERE cycle_id = $1 AND student_id = $2 AND batch = $3
           AND semester_norm = $4 AND alloc_class = 'CORE'
           AND status = ANY($5::text[])",
    )
    .bind(window.planning_cycle_id)
    .bind(student_id)
    .bind(&profile.batch)
    .bind(&window.semester_norm)
    .bind(&window.credit_basis_statuses)
    .fetch_all(&mut **transaction)
    .await?;

    let mut base_credits = 0.0f64;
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

    // Eligible/selected elective rows for this student, filtered by audience
    let candidate_rows = sqlx::query(
        "SELECT a.id AS allocation_id, a.course_code, a.course_title, a.credits,
                a.department, a.category, a.attribute, a.source_type,
                a.status AS allocation_status,
                COALESCE(d.decision, 'ACTIVE') AS decision
         FROM app.plan_allocation a
         LEFT JOIN app.plan_course_decision d
           ON d.cycle_id = a.cycle_id AND d.batch = a.batch
          AND d.semester_norm = a.semester_norm
          AND upper(btrim(d.course_code)) = upper(btrim(a.course_code))
         WHERE a.cycle_id = $1
           AND trim(a.student_id) = trim($2)
           AND (
             replace(upper(trim(a.batch)), ' ', '') = replace(upper(trim($3)), ' ', '')
             OR a.batch = $3
           )
           AND a.semester_norm = $4
           AND a.alloc_class = 'ELECTIVE'
           AND a.status IN ('ELIGIBLE', 'SELECTED')
           AND (
             $5 = 'ALL'
             OR ($5 = 'BATCHES' AND (
               a.batch = ANY($6)
               OR EXISTS (
                 SELECT 1 FROM unnest($6) tb
                 WHERE replace(upper(trim(tb)), ' ', '') = replace(upper(trim(a.batch)), ' ', '')
               )
             ))
             OR ($5 = 'STUDENTS' AND trim($2) = ANY($7))
           )
         ORDER BY a.course_code",
    )
    .bind(window.planning_cycle_id)
    .bind(student_id)
    .bind(&profile.batch)
    .bind(&window.semester_norm)
    .bind(&window.target_mode)
    .bind(&window.target_batches)
    .bind(&window.target_students)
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
                    window.planning_cycle_id,
                    &profile.batch,
                    &window.semester_norm,
                    row.try_get("course_code").map_err(|_| ApiError::Internal)?,
                )
                .await?;
            }
            continue;
        }

        let source_type: String = row
            .try_get("source_type")
            .map_err(|_| ApiError::Internal)?;
        if !profile_matches_source_type(profile, &source_type) {
            continue;
        }

        let credits_str: Option<String> = row.try_get("credits").map_err(|_| ApiError::Internal)?;
        let credits = credits_str
            .as_deref()
            .and_then(|s| s.parse::<f64>().ok())
            .filter(|&v| v.is_finite() && v >= 0.0)
            .ok_or(ApiError::Unavailable)?;

        options.push(json!({
            "allocationId": row.try_get::<i64, _>("allocation_id").map_err(|_| ApiError::Internal)?,
            "courseCode": row.try_get::<String, _>("course_code").map_err(|_| ApiError::Internal)?,
            "courseTitle": row.try_get::<Option<String>, _>("course_title").map_err(|_| ApiError::Internal)?,
            "credits": credits,
            "department": row.try_get::<Option<String>, _>("department").map_err(|_| ApiError::Internal)?,
            "category": row.try_get::<Option<String>, _>("category").map_err(|_| ApiError::Internal)?,
            "sourceType": source_type,
            "alreadySelected": allocation_status == "SELECTED"
        }));
    }

    Ok((base_credits, options))
}

// ── Handlers ──────────────────────────────────────────────────────────────────

/// GET /student/selection-windows
/// Lists published/open selection windows for the authenticated student,
/// derived from their existing plan_allocation rows in plan_cycle.
async fn list_selection_windows(
    request: HttpRequest,
    state: web::Data<AppState>,
) -> Result<HttpResponse, ApiError> {
    let session = require_student_session(&request, &state).await?;
    let profile = student_profile(&state, &session.student_id).await?;

    let rows = sqlx::query(
        "SELECT DISTINCT esc.planning_cycle_id, pc.academic_year,
                esc.status, esc.opens_at, esc.closes_at,
                esc.target_terms
         FROM app.plan_elective_selection_config esc
         JOIN app.plan_cycle pc ON pc.id = esc.planning_cycle_id
         WHERE esc.status IN ('PUBLISHED', 'OPEN', 'PAUSED', 'CLOSED')
           AND (
             esc.target_mode = 'ALL'
             OR (
               esc.target_mode = 'BATCHES'
               AND (
                 $1 = ANY(esc.target_batches)
                 OR EXISTS (
                   SELECT 1 FROM unnest(esc.target_batches) tb
                   WHERE UPPER(TRIM(tb)) = UPPER(TRIM($1))
                      OR REPLACE(UPPER(tb), ' ', '') = REPLACE(UPPER($1), ' ', '')
                 )
               )
             )
             OR (
               esc.target_mode = 'STUDENTS'
               AND (
                 $2 = ANY(esc.target_students)
                 OR EXISTS (
                   SELECT 1 FROM unnest(esc.target_students) ts
                   WHERE UPPER(TRIM(ts)) = UPPER(TRIM($2))
                 )
               )
             )
           )
           AND EXISTS (
             SELECT 1 FROM app.plan_allocation a
             WHERE a.cycle_id = esc.planning_cycle_id
               AND TRIM(a.student_id) = TRIM($2)
               AND a.alloc_class = 'ELECTIVE'
               AND a.status IN ('ELIGIBLE', 'SELECTED')
           )
         ORDER BY esc.opens_at DESC
         LIMIT 50",
    )
    .bind(&profile.batch)
    .bind(&session.student_id)
    .fetch_all(&state.postgres)
    .await?;

    let mut windows = Vec::with_capacity(rows.len());
    for row in rows {
        let status: String = row.try_get("status").map_err(|_| ApiError::Internal)?;
        let opens_at: DateTime<Utc> = row.try_get("opens_at").map_err(|_| ApiError::Internal)?;
        let closes_at: DateTime<Utc> = row.try_get("closes_at").map_err(|_| ApiError::Internal)?;
        let is_open =
            cycle_is_open(status == "OPEN", opens_at, closes_at, Utc::now());
        let mut target_terms: Vec<String> = row
            .try_get("target_terms")
            .unwrap_or_default();
        let pc_id = row.try_get::<i32, _>("planning_cycle_id").map_err(|_| ApiError::Internal)?;
        let ay = row.try_get::<String, _>("academic_year").map_err(|_| ApiError::Internal)?;

        if target_terms.is_empty() {
            let terms_rows = sqlx::query(
                "SELECT DISTINCT semester_norm FROM app.plan_allocation
                 WHERE cycle_id = $1 AND TRIM(student_id) = TRIM($2)
                   AND alloc_class = 'ELECTIVE' AND status != 'REMOVED'
                 ORDER BY semester_norm"
            )
            .bind(pc_id)
            .bind(&session.student_id)
            .fetch_all(&state.postgres)
            .await
            .unwrap_or_default();
            target_terms = terms_rows.iter().filter_map(|r| r.try_get("semester_norm").ok()).collect();
        }

        let first_term = target_terms.first().cloned();
        windows.push(json!({
            "id": pc_id.to_string(),
            "planningCycleId": pc_id,
            "academicYear": &ay,
            "title": format!("{} Elective Selection", ay),
            "status": status,
            "opensAt": opens_at,
            "closesAt": closes_at,
            "isOpen": is_open,
            "terms": &target_terms,
            "targetTerms": &target_terms,
            "selectedTerm": first_term
        }));
    }

    Ok(HttpResponse::Ok()
        .insert_header(("Cache-Control", "no-store"))
        .json(json!({ "data": { "cycles": &windows, "windows": &windows } })))
}

/// GET /student/planning-cycles/{id}/terms/{semester}/options
async fn options(
    request: HttpRequest,
    state: web::Data<AppState>,
    path: web::Path<CycleTerm>,
) -> Result<HttpResponse, ApiError> {
    let session = require_student_session(&request, &state).await?;
    let profile = student_profile(&state, &session.student_id).await?;
    let path = path.into_inner();
    let window =
        load_window_for_student(&state, path.planning_cycle_id, &path.semester_norm, &profile, &session.student_id)
            .await?;

    let mut transaction = state.postgres.begin().await?;
    let (base_credits, all_options) =
        load_options_tx(&mut transaction, &session.student_id, &window, &profile).await?;
    transaction.commit().await?;

    let eligible_credits: f64 = all_options
        .iter()
        .filter(|o| o.get("alreadySelected").and_then(|v| v.as_bool()) != Some(true))
        .filter_map(|o| o.get("credits").and_then(|v| v.as_f64()))
        .sum();
    let selected_credits: f64 = all_options
        .iter()
        .filter(|o| o.get("alreadySelected").and_then(|v| v.as_bool()) == Some(true))
        .filter_map(|o| o.get("credits").and_then(|v| v.as_f64()))
        .sum();
    let saved_choices: Vec<_> = all_options
        .iter()
        .filter(|o| o.get("alreadySelected").and_then(|v| v.as_bool()) == Some(true))
        .cloned()
        .collect();
    let eligible_options: Vec<_> = all_options
        .into_iter()
        .filter(|o| o.get("alreadySelected").and_then(|v| v.as_bool()) != Some(true))
        .collect();

    Ok(HttpResponse::Ok()
        .insert_header(("Cache-Control", "no-store"))
        .json(json!({
            "data": {
                "planningCycleId": window.planning_cycle_id,
                "semesterNorm": window.semester_norm,
                "options": eligible_options,
                "savedChoices": saved_choices,
                "credits": {
                    "base": base_credits,
                    "eligibleElectives": eligible_credits,
                    "selectedElectives": selected_credits,
                    "projectedTotal": base_credits + selected_credits,
                    "minimumTarget": window.minimum_target_credits,
                    "maximumTarget": window.maximum_target_credits
                },
                "selectionOpen": window.status == "OPEN"
                    && cycle_is_open(true, window.opens_at, window.closes_at, Utc::now())
            }
        })))
}

/// GET /student/planning-cycles/{id}/terms/{semester}/selection
async fn selection(
    request: HttpRequest,
    state: web::Data<AppState>,
    path: web::Path<CycleTerm>,
) -> Result<HttpResponse, ApiError> {
    let session = require_student_session(&request, &state).await?;
    let profile = student_profile(&state, &session.student_id).await?;
    let path = path.into_inner();
    // Verify access
    load_window_for_student(&state, path.planning_cycle_id, &path.semester_norm, &profile, &session.student_id)
        .await?;

    let submission = sqlx::query(
        "SELECT id, state, revision, computed_credit_totals
         FROM app.elective_portal_student_submission
         WHERE planning_cycle_id = $1 AND student_id = $2",
    )
    .bind(path.planning_cycle_id)
    .bind(&session.student_id)
    .fetch_optional(&state.postgres)
    .await?;

    let Some(submission) = submission else {
        return Ok(HttpResponse::Ok().json(json!({ "data": { "state": "NONE", "courses": [] } })));
    };

    let submission_id: Uuid = submission.try_get("id").map_err(|_| ApiError::Internal)?;
    let revision: i32 = submission.try_get("revision").map_err(|_| ApiError::Internal)?;

    // Items are stored in elective_portal_submission_item (append-only history)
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
            let credits_str: Option<String> =
                row.try_get("credits").map_err(|_| ApiError::Internal)?;
            let credits = credits_str
                .as_deref()
                .and_then(|s| s.parse::<f64>().ok())
                .unwrap_or(0.0);
            Ok(json!({
                "courseCode": row.try_get::<String, _>("course_code").map_err(|_| ApiError::Internal)?,
                "courseTitle": row.try_get::<Option<String>, _>("course_title").map_err(|_| ApiError::Internal)?,
                "credits": credits,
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
    path: web::Path<CycleTerm>,
    body: web::Json<SelectionRequest>,
) -> Result<HttpResponse, ApiError> {
    require_same_origin(&request, &state)?;
    let session = require_student_session(&request, &state).await?;
    let key = idempotency_key(&request)?;
    let path = path.into_inner();
    persist_selection(
        &state,
        &session,
        path.planning_cycle_id,
        &path.semester_norm,
        &body.course_codes,
        false,
        key,
    )
    .await
}

async fn submit(
    request: HttpRequest,
    state: web::Data<AppState>,
    path: web::Path<CycleTerm>,
    body: web::Json<SelectionRequest>,
) -> Result<HttpResponse, ApiError> {
    require_same_origin(&request, &state)?;
    let session = require_student_session(&request, &state).await?;
    let key = idempotency_key(&request)?;
    let path = path.into_inner();
    persist_selection(
        &state,
        &session,
        path.planning_cycle_id,
        &path.semester_norm,
        &body.course_codes,
        true,
        key,
    )
    .await
}

/// Shared core for draft and submit operations.
/// Uses SERIALIZABLE isolation + idempotency to ensure exactly-once semantics.
/// All eligibility is re-validated live at commit time from plan_allocation and
/// plan_course_decision — no snapshot/client payload is trusted.
async fn persist_selection(
    state: &AppState,
    session: &StudentSession,
    planning_cycle_id: i32,
    semester_norm: &str,
    course_codes: &[String],
    submit: bool,
    idempotency_key: &str,
) -> Result<HttpResponse, ApiError> {
    if course_codes.len() > 100 {
        return Err(ApiError::Validation("Select no more than 100 courses."));
    }
    let normalized = course_codes
        .iter()
        .map(|c| normalize_course_code(c))
        .collect::<Vec<_>>();
    if normalized.iter().any(|c| c.is_empty() || c.len() > 64) {
        return Err(ApiError::Validation("Choose valid course codes."));
    }
    let mut canonical_codes = normalized.clone();
    canonical_codes.sort();
    let request_hash = Sha256::digest(
        serde_json::to_vec(&json!({
            "planningCycleId": planning_cycle_id,
            "semesterNorm": semester_norm,
            "courseCodes": canonical_codes,
            "submit": submit
        }))
        .map_err(|_| ApiError::Internal)?,
    );

    let mut transaction = state.postgres.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL SERIALIZABLE")
        .execute(&mut *transaction)
        .await?;

    // Idempotency check
    let scope = format!("student-selection:{planning_cycle_id}:{semester_norm}");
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

    // Load student profile and window inside the transaction
    let profile = student_profile(state, &session.student_id).await?;
    let window =
        load_window_for_student_tx(&mut transaction, planning_cycle_id, semester_norm, &profile, &session.student_id)
            .await?;

    // Window must be OPEN and within time bounds for any mutation
    if window.status != "OPEN"
        || !cycle_is_open(true, window.opens_at, window.closes_at, Utc::now())
    {
        return Err(ApiError::Conflict(
            "This selection window is not open for changes.",
        ));
    }

    // Load live options (re-validated against allocation + course decisions)
    let (base_credits, options) =
        load_options_tx(&mut transaction, &session.student_id, &window, &profile).await?;

    let eligible: std::collections::HashSet<String> = options
        .iter()
        .filter_map(|o| o.get("courseCode").and_then(|v| v.as_str()))
        .map(normalize_course_code)
        .collect();
    if normalized.iter().any(|c| !eligible.contains(c)) {
        return Err(ApiError::Conflict(
            "One or more selected courses are no longer eligible.",
        ));
    }

    let selected: std::collections::HashSet<String> =
        normalized.iter().cloned().collect();
    validate_group_rules(&window.group_rules, &options, &selected, submit)?;

    let selected_credits: f64 = options
        .iter()
        .filter(|o| {
            o.get("courseCode")
                .and_then(|v| v.as_str())
                .is_some_and(|c| selected.contains(&normalize_course_code(c)))
        })
        .filter_map(|o| o.get("credits").and_then(|v| v.as_f64()))
        .sum();

    validate_selection_set(
        &normalized,
        window
            .maximum_elective_count
            .and_then(|v| usize::try_from(v).ok()),
        base_credits + selected_credits,
        if submit { window.minimum_target_credits } else { 0.0 },
        window.maximum_target_credits,
    )
    .map_err(ApiError::Validation)?;

    // Upsert submission record
    let existing = sqlx::query(
        "SELECT id, state, revision
         FROM app.elective_portal_student_submission
         WHERE planning_cycle_id = $1 AND student_id = $2 FOR UPDATE",
    )
    .bind(planning_cycle_id)
    .bind(&session.student_id)
    .fetch_optional(&mut *transaction)
    .await?;

    let (submission_id, revision, current_state) = if let Some(row) = existing {
        let current_state: String = row.try_get("state").map_err(|_| ApiError::Internal)?;
        if !matches!(
            current_state.as_str(),
            "DRAFT" | "REOPENED" | "SUBMITTED" | "INVALIDATED"
        ) {
            return Err(ApiError::Conflict("This selection cannot be changed."));
        }
        (
            row.try_get::<Uuid, _>("id").map_err(|_| ApiError::Internal)?,
            row.try_get::<i32, _>("revision").map_err(|_| ApiError::Internal)? + 1,
            current_state,
        )
    } else {
        (Uuid::new_v4(), 1, "DRAFT".to_owned())
    };

    let new_state = if submit { "SUBMITTED" } else { "DRAFT" };
    let totals = json!({
        "baseCredits": base_credits,
        "selectedElectiveCredits": selected_credits,
        "projectedTotalCredits": base_credits + selected_credits,
        "minimumTargetCredits": window.minimum_target_credits,
        "maximumTargetCredits": window.maximum_target_credits
    });

    sqlx::query(
        "INSERT INTO app.elective_portal_student_submission
           (id, planning_cycle_id, student_id, state, revision,
            computed_credit_totals, submitted_at, submitted_by)
         VALUES ($1, $2, $3, $4, $5, $6,
                 CASE WHEN $4 = 'SUBMITTED' THEN now() END,
                 CASE WHEN $4 = 'SUBMITTED' THEN $3 END)
         ON CONFLICT (planning_cycle_id, student_id)
         DO UPDATE SET state = EXCLUDED.state, revision = EXCLUDED.revision,
           computed_credit_totals = EXCLUDED.computed_credit_totals,
           submitted_at = EXCLUDED.submitted_at, submitted_by = EXCLUDED.submitted_by,
           updated_at = now(), row_version = app.elective_portal_student_submission.row_version + 1",
    )
    .bind(submission_id)
    .bind(planning_cycle_id)
    .bind(&session.student_id)
    .bind(new_state)
    .bind(revision)
    .bind(&totals)
    .execute(&mut *transaction)
    .await?;

    // Reset previously SELECTED rows back to ELIGIBLE (only unlocked, ACTIVE-decision rows)
    sqlx::query(
        "UPDATE app.plan_allocation a SET status = 'ELIGIBLE', selection_id = NULL,
           updated_at = now()
         WHERE a.cycle_id = $1 AND a.student_id = $2 AND a.alloc_class = 'ELECTIVE'
           AND a.batch = $3 AND a.semester_norm = $4
           AND a.status = 'SELECTED' AND a.locked = false
           AND NOT EXISTS ( SELECT 1 FROM app.plan_course_decision d WHERE d.cycle_id = a.cycle_id AND d.batch = a.batch AND d.semester_norm = a.semester_norm AND upper(btrim(d.course_code)) = upper(btrim(a.course_code)) AND d.decision = 'DROPPED' )",
    )
    .bind(planning_cycle_id)
    .bind(&session.student_id)
    .bind(&profile.batch)
    .bind(semester_norm)
    .execute(&mut *transaction)
    .await?;

    // Mark newly selected rows as SELECTED
    for code in &normalized {
        let affected: Vec<i64> = sqlx::query_scalar(
            "UPDATE app.plan_allocation a SET status = 'SELECTED',
               updated_at = now(), decided_at = now()
             WHERE a.cycle_id = $1 AND a.student_id = $2 AND a.batch = $3
               AND a.semester_norm = $4 AND a.alloc_class = 'ELECTIVE'
               AND a.status = 'ELIGIBLE' AND a.locked = false
               AND upper(btrim(a.course_code)) = $5
               AND NOT EXISTS ( SELECT 1 FROM app.plan_course_decision d WHERE d.cycle_id = a.cycle_id AND d.batch = a.batch AND d.semester_norm = a.semester_norm AND upper(btrim(d.course_code)) = upper(btrim(a.course_code)) AND d.decision = 'DROPPED' )
             RETURNING a.id",
        )
        .bind(planning_cycle_id)
        .bind(&session.student_id)
        .bind(&profile.batch)
        .bind(semester_norm)
        .bind(code)
        .fetch_all(&mut *transaction)
        .await?;

        if affected.len() != 1 {
            return Err(ApiError::Conflict(
                "A selected course changed or is ambiguous. Contact the administrator.",
            ));
        }
        let allocation_id = affected[0];

        // Write submission item (append-only history with denormalized course metadata)
        let option = options
            .iter()
            .find(|o| {
                o.get("courseCode")
                    .and_then(|v| v.as_str())
                    .is_some_and(|c| normalize_course_code(c) == *code)
            })
            .ok_or(ApiError::Internal)?;
        sqlx::query(
            "INSERT INTO app.elective_portal_submission_item
               (id, submission_id, revision, source_allocation_id,
                batch, semester_norm, course_code, course_title,
                credits, department, category, source_type)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)",
        )
        .bind(Uuid::new_v4())
        .bind(submission_id)
        .bind(revision)
        .bind(allocation_id)
        .bind(&profile.batch)
        .bind(semester_norm)
        .bind(option.get("courseCode").and_then(|v| v.as_str()).unwrap_or(""))
        .bind(option.get("courseTitle").and_then(|v| v.as_str()))
        .bind(
            option
                .get("credits")
                .and_then(|v| v.as_f64())
                .unwrap_or(0.0),
        )
        .bind(option.get("department").and_then(|v| v.as_str()))
        .bind(option.get("category").and_then(|v| v.as_str()))
        .bind(
            option
                .get("sourceType")
                .and_then(|v| v.as_str())
                .unwrap_or("BATCH_WIDE"),
        )
        .execute(&mut *transaction)
        .await?;
    }

    if current_state == "SUBMITTED" && !submit {
        sqlx::query(
            "UPDATE app.elective_portal_student_submission
             SET submitted_at = NULL, submitted_by = NULL
             WHERE id = $1",
        )
        .bind(submission_id)
        .execute(&mut *transaction)
        .await?;
    }

    let response_data = json!({
        "data": {
            "submissionId": submission_id,
            "planningCycleId": planning_cycle_id,
            "semesterNorm": semester_norm,
            "state": new_state,
            "revision": revision,
            "credits": totals
        }
    });

    // Mark idempotency record COMPLETED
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

/// GET /student/planning-cycles/{id}/terms/{semester}/receipt
async fn receipt(
    request: HttpRequest,
    state: web::Data<AppState>,
    path: web::Path<CycleTerm>,
) -> Result<HttpResponse, ApiError> {
    let session = require_student_session(&request, &state).await?;
    let path = path.into_inner();
    let row = sqlx::query(
        "SELECT id, state, revision, submitted_at, computed_credit_totals
         FROM app.elective_portal_student_submission
         WHERE planning_cycle_id = $1 AND student_id = $2",
    )
    .bind(path.planning_cycle_id)
    .bind(&session.student_id)
    .fetch_optional(&state.postgres)
    .await?
    .ok_or(ApiError::NotFound(
        "No submission receipt exists for this planning cycle and term.",
    ))?;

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

// ── Utilities ─────────────────────────────────────────────────────────────────

fn normalize_course_code(code: &str) -> String {
    code.trim().to_ascii_uppercase()
}

fn idempotency_key(request: &HttpRequest) -> Result<&str, ApiError> {
    let value = request
        .headers()
        .get("idempotency-key")
        .and_then(|h| h.to_str().ok())
        .ok_or(ApiError::BadRequest("An idempotency key is required."))?;
    if !(16..=128).contains(&value.len())
        || !value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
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
    #[derive(serde::Deserialize)]
    #[serde(deny_unknown_fields, rename_all = "camelCase")]
    struct GroupRule {
        min_count: Option<usize>,
        max_count: Option<usize>,
    }

    let rules: std::collections::BTreeMap<String, GroupRule> =
        serde_json::from_value(rules_value.clone()).map_err(|_| ApiError::Internal)?;
    for (tag, rule) in rules {
        let matching_options: Vec<_> = options
            .iter()
            .filter(|o| {
                ["category", "attribute"].iter().any(|field| {
                    o.get(*field)
                        .and_then(|v| v.as_str())
                        .is_some_and(|v| v.eq_ignore_ascii_case(&tag))
                })
            })
            .collect();
        let selected_count = matching_options
            .iter()
            .filter(|o| {
                o.get("courseCode")
                    .and_then(|v| v.as_str())
                    .is_some_and(|c| selected.contains(&normalize_course_code(c)))
            })
            .count();
        if rule.max_count.is_some_and(|max| selected_count > max) {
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
         VALUES (gen_random_uuid(), $1, $2, $3, $4, 'MISSING_COURSE_DECISION')
         ON CONFLICT (planning_cycle_id, batch, semester_norm, course_code, issue_code)
         DO UPDATE SET last_seen_at = now(), status =
           CASE WHEN app.elective_portal_course_resolution.status = 'RESOLVED'
             THEN 'OPEN' ELSE app.elective_portal_course_resolution.status END",
    )
    .bind(planning_cycle_id)
    .bind(batch)
    .bind(semester)
    .bind(course_code)
    .execute(&mut **transaction)
    .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{resolve_credit_range, StudentProfile};
    use serde_json::json;

    fn profile(minor: Option<&str>) -> StudentProfile {
        StudentProfile {
            batch: "UGLE2024".to_owned(),
            major: Some("Computer Science".to_owned()),
            secondary_major: None,
            minor: minor.map(str::to_owned),
        }
    }

    #[test]
    fn credit_range_resolution_prefers_student_then_exact_major_minor_then_batch() {
        let policies = json!({
            "default": { "minimum_credits": 16, "maximum_credits": 20 },
            "batches": {
                "UGLE2024": { "minimum_credits": 17, "maximum_credits": 21 }
            },
            "major_minor": [{
                "major": "Computer Science",
                "minor": "Design",
                "minimum_credits": 18,
                "maximum_credits": 22
            }],
            "students": {
                "S100": { "minimum_credits": 19, "maximum_credits": 23 }
            }
        });

        assert_eq!(
            resolve_credit_range(&policies, &profile(Some("Design")), "S100"),
            (19.0, 23.0)
        );
        assert_eq!(
            resolve_credit_range(&policies, &profile(Some("design")), "S101"),
            (18.0, 22.0)
        );
        assert_eq!(
            resolve_credit_range(&policies, &profile(Some("UNDECLARED MINOR")), "S102"),
            (17.0, 21.0)
        );
        assert_eq!(
            resolve_credit_range(&json!({
                "default": { "minimum_credits": 18, "maximum_credits": 1000 }
            }), &profile(None), "S103"),
            (18.0, 21.0)
        );
    }
}
