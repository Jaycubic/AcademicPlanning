use actix_web::{web, HttpRequest, HttpResponse, Scope};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::Row;
use std::collections::{BTreeMap, HashSet};

use crate::{
    auth::{require_same_origin, require_staff},
    errors::ApiError,
    state::AppState,
};

// ── Route registration ────────────────────────────────────────────────────────

pub fn scope() -> Scope {
    web::scope("/admin")
        // Selection-config operations keyed by existing planning cycle id
        .route(
            "/planning-cycles/{planning_cycle_id}/elective-selection",
            web::get().to(get_selection_config),
        )
        .route(
            "/planning-cycles/{planning_cycle_id}/elective-selection",
            web::put().to(update_selection_config),
        )
        .route(
            "/planning-cycles/{planning_cycle_id}/elective-selection/publish",
            web::post().to(publish_selection),
        )
        .route(
            "/planning-cycles/{planning_cycle_id}/elective-selection/pause",
            web::post().to(pause_selection),
        )
        .route(
            "/planning-cycles/{planning_cycle_id}/elective-selection/resume",
            web::post().to(resume_selection),
        )
        .route(
            "/planning-cycles/{planning_cycle_id}/elective-selection/close",
            web::post().to(close_selection),
        )
        .route(
            "/planning-cycles/{planning_cycle_id}/elective-selection/preview",
            web::get().to(preview_selection),
        )
        .route(
            "/planning-cycles/{planning_cycle_id}/elective-selection/reselection",
            web::get().to(list_reselection),
        )
        // Course-resolution queue (scoped to a planning cycle)
        .route(
            "/planning-cycles/{planning_cycle_id}/resolutions",
            web::get().to(list_resolutions),
        )
        .route(
            "/resolutions/{resolution_id}/resolve",
            web::post().to(resolve_issue),
        )
}

// ── Request/response types ────────────────────────────────────────────────────

/// Body for PUT /admin/planning-cycles/{id}/elective-selection.
/// All fields are optional; only supplied fields are updated.
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct UpdateSelectionConfig {
    #[serde(rename = "opensAt")]
    opens_at: Option<DateTime<Utc>>,
    #[serde(rename = "closesAt")]
    closes_at: Option<DateTime<Utc>>,
    #[serde(rename = "targetMode")]
    target_mode: Option<String>,
    #[serde(rename = "targetBatches")]
    target_batches: Option<Vec<String>>,
    #[serde(rename = "targetStudents")]
    target_students: Option<Vec<String>>,
    #[serde(rename = "targetTerms")]
    target_terms: Option<Vec<String>>,
    #[serde(rename = "creditRangePolicies")]
    credit_range_policies: Option<serde_json::Value>,
    #[serde(rename = "maximumElectiveCount")]
    maximum_elective_count: Option<i32>,
    #[serde(rename = "groupRules")]
    group_rules: Option<BTreeMap<String, GroupRule>>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct GroupRule {
    min_count: Option<i32>,
    max_count: Option<i32>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ResolveIssue {
    note: String,
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/// Load the planning cycle row and verify it exists. Returns (academic_year, config_batches).
async fn load_planning_cycle(
    state: &AppState,
    planning_cycle_id: i32,
) -> Result<serde_json::Value, ApiError> {
    let row = sqlx::query(
        "SELECT id, academic_year, config FROM app.plan_cycle WHERE id = $1",
    )
    .bind(planning_cycle_id)
    .fetch_optional(&state.postgres)
    .await?
    .ok_or(ApiError::NotFound("Planning cycle not found."))?;
    let config: serde_json::Value = row.try_get("config").map_err(|_| ApiError::Internal)?;
    Ok(config)
}

fn validate_update_body(body: &UpdateSelectionConfig) -> Result<(), ApiError> {
    if let (Some(opens), Some(closes)) = (body.opens_at, body.closes_at) {
        if opens >= closes {
            return Err(ApiError::Validation("opensAt must be before closesAt."));
        }
    }
    if let Some(mode) = &body.target_mode {
        if !matches!(mode.as_str(), "BATCHES" | "STUDENTS" | "ALL") {
            return Err(ApiError::Validation(
                "targetMode must be BATCHES, STUDENTS, or ALL.",
            ));
        }
    }
    if let Some(count) = body.maximum_elective_count {
        if count < 0 {
            return Err(ApiError::Validation("maximumElectiveCount must be >= 0."));
        }
    }
    if let Some(policies) = &body.credit_range_policies {
        validate_credit_ranges(policies)?;
    }
    if let Some(rules) = &body.group_rules {
        for (tag, rule) in rules {
            if tag.trim().is_empty() || tag.len() > 100 {
                return Err(ApiError::Validation("A group rule tag is invalid."));
            }
            if rule.min_count.is_some_and(|v| v < 0) || rule.max_count.is_some_and(|v| v < 0) {
                return Err(ApiError::Validation("Group rule counts must be >= 0."));
            }
            if matches!((rule.min_count, rule.max_count), (Some(min), Some(max)) if min > max) {
                return Err(ApiError::Validation(
                    "Group rule minCount cannot exceed maxCount.",
                ));
            }
        }
    }
    Ok(())
}

fn validate_credit_range(value: &serde_json::Value) -> Result<(), ApiError> {
    let minimum = value
        .get("minimum_credits")
        .and_then(serde_json::Value::as_f64);
    let maximum = value
        .get("maximum_credits")
        .and_then(serde_json::Value::as_f64);
    if !matches!((minimum, maximum), (Some(min), Some(max)) if min.is_finite() && max.is_finite() && min >= 0.0 && max >= min && max <= 999.0) {
        return Err(ApiError::Validation(
            "Credit ranges require valid minimum and maximum values between 0 and 999.",
        ));
    }
    Ok(())
}

fn validate_credit_ranges(value: &serde_json::Value) -> Result<(), ApiError> {
    let object = value
        .as_object()
        .ok_or(ApiError::Validation("Credit range settings must be an object."))?;
    if let Some(range) = object.get("default") {
        validate_credit_range(range)?;
    }
    for key in ["batches", "students"] {
        if let Some(ranges) = object.get(key) {
            let ranges = ranges
                .as_object()
                .ok_or(ApiError::Validation("Batch and student ranges must be objects."))?;
            for range in ranges.values() {
                validate_credit_range(range)?;
            }
        }
    }
    if let Some(rules) = object.get("major_minor") {
        let rules = rules.as_array().ok_or(ApiError::Validation(
            "Major + Minor ranges must be an array.",
        ))?;
        let mut seen_pairs = HashSet::new();
        for rule in rules {
            let major = rule
                .get("major")
                .and_then(serde_json::Value::as_str)
                .map(str::trim)
                .filter(|value| !value.is_empty());
            let minor = rule
                .get("minor")
                .and_then(serde_json::Value::as_str)
                .map(str::trim)
                .filter(|value| !value.is_empty());
            let (Some(major), Some(minor)) = (major, minor) else {
                return Err(ApiError::Validation(
                    "Interdisciplinary ranges require both a Major and a Minor.",
                ));
            };
            let pair = format!(
                "{}\0{}",
                major.split_whitespace().collect::<Vec<_>>().join(" ").to_uppercase(),
                minor.split_whitespace().collect::<Vec<_>>().join(" ").to_uppercase()
            );
            if !seen_pairs.insert(pair) {
                return Err(ApiError::Validation(
                    "Duplicate Major + Minor credit range.",
                ));
            }
            validate_credit_range(rule)?;
        }
    }
    Ok(())
}

fn row_to_config_json(row: &sqlx::postgres::PgRow) -> Result<serde_json::Value, ApiError> {
    Ok(json!({
        "planningCycleId": row.try_get::<i32, _>("planning_cycle_id").map_err(|_| ApiError::Internal)?,
        "status": row.try_get::<String, _>("status").map_err(|_| ApiError::Internal)?,
        "opensAt": row.try_get::<Option<DateTime<Utc>>, _>("opens_at").map_err(|_| ApiError::Internal)?,
        "closesAt": row.try_get::<Option<DateTime<Utc>>, _>("closes_at").map_err(|_| ApiError::Internal)?,
        "targetMode": row.try_get::<String, _>("target_mode").map_err(|_| ApiError::Internal)?,
        "targetBatches": row.try_get::<Vec<String>, _>("target_batches").map_err(|_| ApiError::Internal)?,
        "targetStudents": row.try_get::<Vec<String>, _>("target_students").map_err(|_| ApiError::Internal)?,
        "targetTerms": row.try_get::<Vec<String>, _>("target_terms").map_err(|_| ApiError::Internal)?,
        "creditRangePolicies": row.try_get::<serde_json::Value, _>("credit_range_policies").map_err(|_| ApiError::Internal)?,
        "maximumElectiveCount": row.try_get::<Option<i32>, _>("maximum_elective_count").map_err(|_| ApiError::Internal)?,
        "groupRules": row.try_get::<serde_json::Value, _>("group_rules").map_err(|_| ApiError::Internal)?,
        "publishedAt": row.try_get::<Option<DateTime<Utc>>, _>("published_at").map_err(|_| ApiError::Internal)?,
        "rowVersion": row.try_get::<i32, _>("row_version").map_err(|_| ApiError::Internal)?,
        "updatedAt": row.try_get::<DateTime<Utc>, _>("updated_at").map_err(|_| ApiError::Internal)?,
    }))
}

// ── Handlers ──────────────────────────────────────────────────────────────────

/// GET /admin/planning-cycles/{planningCycleId}/elective-selection
/// Returns the current selection config attached to this planning cycle (or a
/// sensible empty draft if none exists yet).
async fn get_selection_config(
    request: HttpRequest,
    state: web::Data<AppState>,
    planning_cycle_id: web::Path<i32>,
) -> Result<HttpResponse, ApiError> {
    let actor = require_staff(&request, &state)?;
    let planning_cycle_id = planning_cycle_id.into_inner();
    // Verify the planning cycle exists
    load_planning_cycle(&state, planning_cycle_id).await?;
    let row = sqlx::query(
        "SELECT planning_cycle_id, status, opens_at, closes_at, target_mode,
                target_batches, target_students, target_terms,
                credit_range_policies, maximum_elective_count, group_rules,
                published_at, row_version, updated_at
         FROM app.plan_elective_selection_config
         WHERE planning_cycle_id = $1",
    )
    .bind(planning_cycle_id)
    .fetch_optional(&state.postgres)
    .await?;
    let _ = actor;
    match row {
        Some(row) => Ok(HttpResponse::Ok().json(json!({
            "data": { "config": row_to_config_json(&row)? }
        }))),
        None => Ok(HttpResponse::Ok().json(json!({
            "data": { "config": null }
        }))),
    }
}

/// PUT /admin/planning-cycles/{planningCycleId}/elective-selection
/// Upserts the selection configuration for a planning cycle that ALREADY EXISTS.
/// Derives academic_year and available batches from the planning cycle itself;
/// the admin must not provide a separate academic year.
async fn update_selection_config(
    request: HttpRequest,
    state: web::Data<AppState>,
    planning_cycle_id: web::Path<i32>,
    body: web::Json<UpdateSelectionConfig>,
) -> Result<HttpResponse, ApiError> {
    require_same_origin(&request, &state)?;
    let actor = require_staff(&request, &state)?;
    let planning_cycle_id = planning_cycle_id.into_inner();
    let body = body.into_inner();
    validate_update_body(&body)?;

    let actor_id = actor.sub.parse::<i32>().map_err(|_| {
        ApiError::Forbidden("Staff assertion must include a numeric staff identifier.")
    })?;

    // Verify the planning cycle exists and get its config to validate batch scope
    let cycle_config = load_planning_cycle(&state, planning_cycle_id).await?;
    let allowed_batches: Vec<String> = cycle_config
        .get("allocation")
        .and_then(|a| a.get("batches"))
        .and_then(|b| b.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(str::to_owned))
                .collect()
        })
        .unwrap_or_default();

    // Validate that target_batches are within the cycle's allocation scope
    if let Some(ref batches) = body.target_batches {
        if !allowed_batches.is_empty() {
            for batch in batches {
                if !allowed_batches.contains(batch) {
                    return Err(ApiError::Validation(
                        "One or more target batches are outside the planning cycle's allocation scope.",
                    ));
                }
            }
        }
    }

    let row = sqlx::query(
        r#"INSERT INTO app.plan_elective_selection_config
           (planning_cycle_id, status,
            opens_at, closes_at, target_mode, target_batches, target_students, target_terms,
            credit_range_policies, policy_by_program_level, maximum_elective_count, group_rules,
            created_by, updated_by)
         VALUES ($1, 'DRAFT',
            $2, $3, $4, $5, $6, $7,
            COALESCE($8, '{"default":{"minimum_credits":18,"maximum_credits":21},"batches":{},"major_minor":[],"students":{}}'::jsonb),
            '{}', $9, $10, $11, $11)
         ON CONFLICT (planning_cycle_id) DO UPDATE
           SET opens_at             = COALESCE($2, app.plan_elective_selection_config.opens_at),
               closes_at            = COALESCE($3, app.plan_elective_selection_config.closes_at),
               target_mode          = COALESCE($4, app.plan_elective_selection_config.target_mode),
               target_batches       = COALESCE($5, app.plan_elective_selection_config.target_batches),
               target_students      = COALESCE($6, app.plan_elective_selection_config.target_students),
               target_terms         = COALESCE($7, app.plan_elective_selection_config.target_terms),
               credit_range_policies = COALESCE($8, app.plan_elective_selection_config.credit_range_policies),
               policy_by_program_level = '{}'::jsonb,
               maximum_elective_count  = COALESCE($9, app.plan_elective_selection_config.maximum_elective_count),
               group_rules          = COALESCE($10, app.plan_elective_selection_config.group_rules),
               updated_by           = $11,
               updated_at           = now(),
               row_version          = app.plan_elective_selection_config.row_version + 1
         WHERE app.plan_elective_selection_config.status IN ('DRAFT', 'PAUSED')
         RETURNING planning_cycle_id, status, opens_at, closes_at, target_mode,
                   target_batches, target_students, target_terms,
                   credit_range_policies, maximum_elective_count, group_rules,
                   published_at, row_version, updated_at"#,
    )
    .bind(planning_cycle_id)
    .bind(body.opens_at)
    .bind(body.closes_at)
    .bind(body.target_mode.as_deref())
    .bind(body.target_batches.as_deref())
    .bind(body.target_students.as_deref())
    .bind(body.target_terms.as_deref())
    .bind(body.credit_range_policies.as_ref())
    .bind(body.maximum_elective_count)
    .bind(
        body.group_rules
            .as_ref()
            .map(|r| serde_json::to_value(r).map_err(|_| ApiError::Internal))
            .transpose()?,
    )
    .bind(actor_id)
    .fetch_optional(&state.postgres)
    .await?;

    match row {
        Some(row) => Ok(HttpResponse::Ok().json(json!({
            "data": { "config": row_to_config_json(&row)? }
        }))),
        None => Err(ApiError::Conflict(
            "Cannot update a published or closed selection window. Pause it first.",
        )),
    }
}

/// POST /admin/planning-cycles/{planningCycleId}/elective-selection/publish
/// Validates preflight and transitions from DRAFT → PUBLISHED.
async fn publish_selection(
    request: HttpRequest,
    state: web::Data<AppState>,
    planning_cycle_id: web::Path<i32>,
) -> Result<HttpResponse, ApiError> {
    require_same_origin(&request, &state)?;
    let actor = require_staff(&request, &state)?;
    let planning_cycle_id = planning_cycle_id.into_inner();
    let actor_id = actor.sub.parse::<i32>().map_err(|_| {
        ApiError::Forbidden("Staff assertion must include a numeric staff identifier.")
    })?;

    let mut transaction = state.postgres.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL SERIALIZABLE")
        .execute(&mut *transaction)
        .await?;

    let config = sqlx::query(
        "SELECT planning_cycle_id, status, opens_at, closes_at,
                target_mode, target_batches, target_students, target_terms
         FROM app.plan_elective_selection_config
         WHERE planning_cycle_id = $1 FOR UPDATE",
    )
    .bind(planning_cycle_id)
    .fetch_optional(&mut *transaction)
    .await?
    .ok_or(ApiError::NotFound(
        "No selection configuration found for this planning cycle.",
    ))?;

    let status: String = config.try_get("status").map_err(|_| ApiError::Internal)?;
    if status != "DRAFT" {
        return Err(ApiError::Conflict(
            "Only a DRAFT selection configuration can be published.",
        ));
    }

    let opens_at: Option<DateTime<Utc>> =
        config.try_get("opens_at").map_err(|_| ApiError::Internal)?;
    let closes_at: Option<DateTime<Utc>> =
        config.try_get("closes_at").map_err(|_| ApiError::Internal)?;
    match (opens_at, closes_at) {
        (Some(o), Some(c)) if o < c => {}
        _ => {
            return Err(ApiError::Validation(
                "Valid opensAt and closesAt must be set before publishing.",
            ))
        }
    }

    let target_mode: String = config
        .try_get("target_mode")
        .map_err(|_| ApiError::Internal)?;
    let target_batches: Vec<String> = config
        .try_get("target_batches")
        .map_err(|_| ApiError::Internal)?;
    let target_students: Vec<String> = config
        .try_get("target_students")
        .map_err(|_| ApiError::Internal)?;

    // Audience must be non-empty
    let has_audience = match target_mode.as_str() {
        "ALL" => true,
        "BATCHES" => !target_batches.is_empty(),
        "STUDENTS" => !target_students.is_empty(),
        _ => false,
    };
    if !has_audience {
        return Err(ApiError::Validation(
            "Select at least one batch or student before publishing.",
        ));
    }

    // Check that eligible elective rows exist for the audience
    let elective_count: i64 = sqlx::query_scalar(
        "SELECT count(DISTINCT a.id)
         FROM app.plan_allocation a
         WHERE a.cycle_id = $1
           AND a.alloc_class = 'ELECTIVE'
           AND a.status IN ('ELIGIBLE', 'SELECTED')
           AND (
             $2 = 'ALL'
             OR ($2 = 'BATCHES' AND a.batch = ANY($3))
             OR ($2 = 'STUDENTS' AND a.student_id = ANY($4))
           )",
    )
    .bind(planning_cycle_id)
    .bind(&target_mode)
    .bind(&target_batches)
    .bind(&target_students)
    .fetch_one(&mut *transaction)
    .await?;

    if elective_count == 0 {
        return Err(ApiError::Conflict(
            "No eligible elective allocations exist for the configured audience. Run allocation first.",
        ));
    }

    sqlx::query(
        "UPDATE app.plan_elective_selection_config
         SET status = 'PUBLISHED', published_at = now(), published_by = $2,
             updated_by = $2, updated_at = now(), row_version = row_version + 1
         WHERE planning_cycle_id = $1 AND status = 'DRAFT'",
    )
    .bind(planning_cycle_id)
    .bind(actor_id)
    .execute(&mut *transaction)
    .await?;

    // Record unresolved decisions as issues
    let unresolved = sqlx::query(
        "SELECT DISTINCT a.batch, a.semester_norm, a.course_code
         FROM app.plan_allocation a
         LEFT JOIN app.plan_course_decision d
           ON d.cycle_id = a.cycle_id AND d.batch = a.batch
          AND d.semester_norm = a.semester_norm
          AND upper(btrim(d.course_code)) = upper(btrim(a.course_code))
         WHERE a.cycle_id = $1
           AND a.alloc_class = 'ELECTIVE' AND a.status = 'ELIGIBLE'
           AND d.id IS NULL",
    )
    .bind(planning_cycle_id)
    .fetch_all(&mut *transaction)
    .await?;

    for issue in &unresolved {
        sqlx::query(
            "INSERT INTO app.elective_portal_course_resolution
               (id, planning_cycle_id, batch, semester_norm, course_code, issue_code)
             VALUES (gen_random_uuid(), $1, $2, $3, $4, 'MISSING_COURSE_DECISION')
             ON CONFLICT (planning_cycle_id, batch, semester_norm, course_code, issue_code)
             DO UPDATE SET last_seen_at = now(),
               status = CASE WHEN app.elective_portal_course_resolution.status = 'RESOLVED'
                 THEN 'OPEN' ELSE app.elective_portal_course_resolution.status END",
        )
        .bind(planning_cycle_id)
        .bind(issue.try_get::<String, _>("batch").map_err(|_| ApiError::Internal)?)
        .bind(issue.try_get::<String, _>("semester_norm").map_err(|_| ApiError::Internal)?)
        .bind(issue.try_get::<String, _>("course_code").map_err(|_| ApiError::Internal)?)
        .execute(&mut *transaction)
        .await?;
    }

    transaction.commit().await?;

    Ok(HttpResponse::Ok().json(json!({
        "data": { "planningCycleId": planning_cycle_id, "status": "PUBLISHED" }
    })))
}

/// POST /admin/planning-cycles/{planningCycleId}/elective-selection/pause
async fn pause_selection(
    request: HttpRequest,
    state: web::Data<AppState>,
    planning_cycle_id: web::Path<i32>,
) -> Result<HttpResponse, ApiError> {
    transition_selection(
        &request,
        &state,
        planning_cycle_id.into_inner(),
        "PAUSED",
        &["PUBLISHED", "OPEN"],
    )
    .await
}

/// POST /admin/planning-cycles/{planningCycleId}/elective-selection/resume
async fn resume_selection(
    request: HttpRequest,
    state: web::Data<AppState>,
    planning_cycle_id: web::Path<i32>,
) -> Result<HttpResponse, ApiError> {
    let planning_cycle_id = planning_cycle_id.into_inner();
    let opens_at: Option<DateTime<Utc>> = sqlx::query_scalar(
        "SELECT opens_at FROM app.plan_elective_selection_config
         WHERE planning_cycle_id = $1 AND status = 'PAUSED'",
    )
    .bind(planning_cycle_id)
    .fetch_optional(&state.postgres)
    .await?;
    let opens_at = opens_at.ok_or(ApiError::Conflict("Only a paused window can be resumed."))?;
    let next_status = if opens_at <= Utc::now() { "OPEN" } else { "PUBLISHED" };
    transition_selection(&request, &state, planning_cycle_id, next_status, &["PAUSED"]).await
}

/// POST /admin/planning-cycles/{planningCycleId}/elective-selection/close
async fn close_selection(
    request: HttpRequest,
    state: web::Data<AppState>,
    planning_cycle_id: web::Path<i32>,
) -> Result<HttpResponse, ApiError> {
    transition_selection(
        &request,
        &state,
        planning_cycle_id.into_inner(),
        "CLOSED",
        &["PUBLISHED", "OPEN", "PAUSED"],
    )
    .await
}

async fn transition_selection(
    request: &HttpRequest,
    state: &web::Data<AppState>,
    planning_cycle_id: i32,
    next_status: &str,
    allowed_current: &[&str],
) -> Result<HttpResponse, ApiError> {
    require_same_origin(request, state)?;
    let actor = require_staff(request, state)?;
    let actor_id = actor.sub.parse::<i32>().map_err(|_| {
        ApiError::Forbidden("Staff assertion must include a numeric staff identifier.")
    })?;
    let mut transaction = state.postgres.begin().await?;
    let current_status: Option<String> = sqlx::query_scalar(
        "SELECT status FROM app.plan_elective_selection_config
         WHERE planning_cycle_id = $1 FOR UPDATE",
    )
    .bind(planning_cycle_id)
    .fetch_optional(&mut *transaction)
    .await?;
    let current_status =
        current_status.ok_or(ApiError::NotFound("Selection configuration not found."))?;
    if !allowed_current.contains(&current_status.as_str()) {
        return Err(ApiError::Conflict(
            "This selection window cannot make that status transition.",
        ));
    }
    if next_status == "OPEN" {
        let in_window: bool = sqlx::query_scalar(
            "SELECT opens_at <= now() AND closes_at > now()
             FROM app.plan_elective_selection_config WHERE planning_cycle_id = $1",
        )
        .bind(planning_cycle_id)
        .fetch_one(&mut *transaction)
        .await?;
        if !in_window {
            return Err(ApiError::Conflict(
                "The selection window is outside its configured time interval.",
            ));
        }
    }
    sqlx::query(
        "UPDATE app.plan_elective_selection_config
         SET status = $2, updated_by = $3, updated_at = now(), row_version = row_version + 1
         WHERE planning_cycle_id = $1",
    )
    .bind(planning_cycle_id)
    .bind(next_status)
    .bind(actor_id)
    .execute(&mut *transaction)
    .await?;
    transaction.commit().await?;
    Ok(HttpResponse::Ok().json(json!({
        "data": {
            "planningCycleId": planning_cycle_id,
            "status": next_status,
            "from": current_status
        }
    })))
}

/// GET /admin/planning-cycles/{planningCycleId}/elective-selection/preview
/// Returns target counts, eligible options, missing-decision issues.
async fn preview_selection(
    request: HttpRequest,
    state: web::Data<AppState>,
    planning_cycle_id: web::Path<i32>,
) -> Result<HttpResponse, ApiError> {
    let actor = require_staff(&request, &state)?;
    let planning_cycle_id = planning_cycle_id.into_inner();
    let _ = actor;

    let config_row = sqlx::query(
        "SELECT status, target_mode, target_batches, target_students, target_terms
         FROM app.plan_elective_selection_config
         WHERE planning_cycle_id = $1",
    )
    .bind(planning_cycle_id)
    .fetch_optional(&state.postgres)
    .await?
    .ok_or(ApiError::NotFound(
        "No selection configuration found for this planning cycle.",
    ))?;

    let target_mode: String = config_row
        .try_get("target_mode")
        .map_err(|_| ApiError::Internal)?;
    let target_batches: Vec<String> = config_row
        .try_get("target_batches")
        .map_err(|_| ApiError::Internal)?;
    let target_students: Vec<String> = config_row
        .try_get("target_students")
        .map_err(|_| ApiError::Internal)?;

    // Eligible elective count
    let eligible_count: i64 = sqlx::query_scalar(
        "SELECT count(DISTINCT a.id)
         FROM app.plan_allocation a
         WHERE a.cycle_id = $1
           AND a.alloc_class = 'ELECTIVE'
           AND a.status IN ('ELIGIBLE', 'SELECTED')
           AND (
             $2 = 'ALL'
             OR ($2 = 'BATCHES' AND a.batch = ANY($3))
             OR ($2 = 'STUDENTS' AND a.student_id = ANY($4))
           )",
    )
    .bind(planning_cycle_id)
    .bind(&target_mode)
    .bind(&target_batches)
    .bind(&target_students)
    .fetch_one(&state.postgres)
    .await?;

    // Affected student count
    let student_count: i64 = sqlx::query_scalar(
        "SELECT count(DISTINCT a.student_id)
         FROM app.plan_allocation a
         WHERE a.cycle_id = $1
           AND a.alloc_class = 'ELECTIVE'
           AND a.status IN ('ELIGIBLE', 'SELECTED')
           AND (
             $2 = 'ALL'
             OR ($2 = 'BATCHES' AND a.batch = ANY($3))
             OR ($2 = 'STUDENTS' AND a.student_id = ANY($4))
           )",
    )
    .bind(planning_cycle_id)
    .bind(&target_mode)
    .bind(&target_batches)
    .bind(&target_students)
    .fetch_one(&state.postgres)
    .await?;

    // Missing decisions
    let missing_rows = sqlx::query(
        "SELECT DISTINCT a.batch, a.semester_norm, a.course_code
         FROM app.plan_allocation a
         LEFT JOIN app.plan_course_decision d
           ON d.cycle_id = a.cycle_id AND d.batch = a.batch
          AND d.semester_norm = a.semester_norm
          AND upper(btrim(d.course_code)) = upper(btrim(a.course_code))
         WHERE a.cycle_id = $1
           AND a.alloc_class = 'ELECTIVE' AND a.status = 'ELIGIBLE'
           AND d.id IS NULL
         ORDER BY a.batch, a.semester_norm, a.course_code
         LIMIT 200",
    )
    .bind(planning_cycle_id)
    .fetch_all(&state.postgres)
    .await?;

    let missing = missing_rows
        .iter()
        .map(|row| {
            Ok(json!({
                "batch": row.try_get::<String, _>("batch").map_err(|_| ApiError::Internal)?,
                "semester": row.try_get::<String, _>("semester_norm").map_err(|_| ApiError::Internal)?,
                "courseCode": row.try_get::<String, _>("course_code").map_err(|_| ApiError::Internal)?
            }))
        })
        .collect::<Result<Vec<_>, ApiError>>()?;

    // Already-selected count
    let selected_count: i64 = sqlx::query_scalar(
        "SELECT count(DISTINCT a.id)
         FROM app.plan_allocation a
         WHERE a.cycle_id = $1
           AND a.alloc_class = 'ELECTIVE'
           AND a.status = 'SELECTED'
           AND (
             $2 = 'ALL'
             OR ($2 = 'BATCHES' AND a.batch = ANY($3))
             OR ($2 = 'STUDENTS' AND a.student_id = ANY($4))
           )",
    )
    .bind(planning_cycle_id)
    .bind(&target_mode)
    .bind(&target_batches)
    .bind(&target_students)
    .fetch_one(&state.postgres)
    .await?;

    Ok(HttpResponse::Ok().json(json!({
        "data": {
            "planningCycleId": planning_cycle_id,
            "eligibleCount": eligible_count,
            "selectedCount": selected_count,
            "affectedStudentCount": student_count,
            "missingDecisionCount": missing.len(),
            "missingDecisions": missing
        }
    })))
}

/// GET /admin/planning-cycles/{planningCycleId}/elective-selection/reselection
/// Returns students who had a SELECTED row that was invalidated (REMOVED) due
/// to a course drop and who have not yet made a replacement selection.
async fn list_reselection(
    request: HttpRequest,
    state: web::Data<AppState>,
    planning_cycle_id: web::Path<i32>,
) -> Result<HttpResponse, ApiError> {
    let actor = require_staff(&request, &state)?;
    let planning_cycle_id = planning_cycle_id.into_inner();
    let _ = actor;

    let rows = sqlx::query(
        "SELECT a.student_id, a.batch, a.semester_norm, a.course_code, a.status_reason,
                a.updated_at
         FROM app.plan_allocation a
         WHERE a.cycle_id = $1
           AND a.alloc_class = 'ELECTIVE'
           AND a.status = 'REMOVED'
           AND a.status_reason = 'ELECTIVE_PORTAL_COURSE_DROPPED'
         ORDER BY a.updated_at DESC
         LIMIT 500",
    )
    .bind(planning_cycle_id)
    .fetch_all(&state.postgres)
    .await?;

    let affected = rows
        .iter()
        .map(|row| {
            Ok(json!({
                "studentId": row.try_get::<String, _>("student_id").map_err(|_| ApiError::Internal)?,
                "batch": row.try_get::<String, _>("batch").map_err(|_| ApiError::Internal)?,
                "semester": row.try_get::<String, _>("semester_norm").map_err(|_| ApiError::Internal)?,
                "droppedCourseCode": row.try_get::<String, _>("course_code").map_err(|_| ApiError::Internal)?,
                "removedAt": row.try_get::<DateTime<Utc>, _>("updated_at").map_err(|_| ApiError::Internal)?
            }))
        })
        .collect::<Result<Vec<_>, ApiError>>()?;

    Ok(HttpResponse::Ok().json(json!({
        "data": { "planningCycleId": planning_cycle_id, "studentsNeedingReselection": affected }
    })))
}

/// GET /admin/planning-cycles/{planningCycleId}/resolutions
/// Returns open course-resolution issues for a specific planning cycle.
async fn list_resolutions(
    request: HttpRequest,
    state: web::Data<AppState>,
    planning_cycle_id: web::Path<i32>,
) -> Result<HttpResponse, ApiError> {
    let _actor = require_staff(&request, &state)?;
    let planning_cycle_id = planning_cycle_id.into_inner();
    let rows = sqlx::query(
        "SELECT id, planning_cycle_id, batch, semester_norm, course_code, issue_code,
                status, first_seen_at, last_seen_at, resolution_note
         FROM app.elective_portal_course_resolution
         WHERE planning_cycle_id = $1 AND status = 'OPEN'
         ORDER BY last_seen_at DESC LIMIT 500",
    )
    .bind(planning_cycle_id)
    .fetch_all(&state.postgres)
    .await?;

    let issues = rows
        .iter()
        .map(|row| {
            Ok(json!({
                "id": row.try_get::<uuid::Uuid, _>("id").map_err(|_| ApiError::Internal)?,
                "planningCycleId": row.try_get::<i32, _>("planning_cycle_id").map_err(|_| ApiError::Internal)?,
                "batch": row.try_get::<String, _>("batch").map_err(|_| ApiError::Internal)?,
                "semester": row.try_get::<String, _>("semester_norm").map_err(|_| ApiError::Internal)?,
                "courseCode": row.try_get::<String, _>("course_code").map_err(|_| ApiError::Internal)?,
                "issue": row.try_get::<String, _>("issue_code").map_err(|_| ApiError::Internal)?,
                "firstSeenAt": row.try_get::<DateTime<Utc>, _>("first_seen_at").map_err(|_| ApiError::Internal)?,
                "lastSeenAt": row.try_get::<DateTime<Utc>, _>("last_seen_at").map_err(|_| ApiError::Internal)?,
                "resolutionNote": row.try_get::<Option<String>, _>("resolution_note").map_err(|_| ApiError::Internal)?
            }))
        })
        .collect::<Result<Vec<_>, ApiError>>()?;

    Ok(HttpResponse::Ok().json(json!({ "data": { "issues": issues } })))
}

async fn resolve_issue(
    request: HttpRequest,
    state: web::Data<AppState>,
    resolution_id: web::Path<uuid::Uuid>,
    body: web::Json<ResolveIssue>,
) -> Result<HttpResponse, ApiError> {
    require_same_origin(&request, &state)?;
    let actor = require_staff(&request, &state)?;
    let note = body.note.trim();
    if note.is_empty() || note.len() > 1000 {
        return Err(ApiError::Validation("Enter a resolution note."));
    }
    let actor_id = actor.sub.parse::<i32>().map_err(|_| {
        ApiError::Forbidden("Staff assertion must include a numeric staff identifier.")
    })?;
    let mut transaction = state.postgres.begin().await?;
    let issue = sqlx::query(
        "SELECT id, planning_cycle_id, batch, semester_norm, course_code
         FROM app.elective_portal_course_resolution
         WHERE id = $1 AND status = 'OPEN' FOR UPDATE",
    )
    .bind(resolution_id.into_inner())
    .fetch_optional(&mut *transaction)
    .await?
    .ok_or(ApiError::Conflict("The issue is no longer open."))?;

    let decision_exists: bool = sqlx::query_scalar(
        "SELECT EXISTS (
           SELECT 1 FROM app.plan_course_decision
           WHERE cycle_id = $1 AND batch = $2 AND semester_norm = $3
             AND upper(btrim(course_code)) = upper(btrim($4))
             AND decision IN ('ACTIVE', 'DROPPED')
         )",
    )
    .bind(issue.try_get::<i32, _>("planning_cycle_id").map_err(|_| ApiError::Internal)?)
    .bind(issue.try_get::<String, _>("batch").map_err(|_| ApiError::Internal)?)
    .bind(issue.try_get::<String, _>("semester_norm").map_err(|_| ApiError::Internal)?)
    .bind(issue.try_get::<String, _>("course_code").map_err(|_| ApiError::Internal)?)
    .fetch_one(&mut *transaction)
    .await?;

    if !decision_exists {
        return Err(ApiError::Conflict(
            "Add an explicit course decision in Course Review before resolving this issue.",
        ));
    }

    let result = sqlx::query(
        "UPDATE app.elective_portal_course_resolution
         SET status = 'RESOLVED', resolved_at = now(), resolved_by = $2,
             resolution_note = $3
         WHERE id = $1 AND status = 'OPEN'",
    )
    .bind(issue.try_get::<uuid::Uuid, _>("id").map_err(|_| ApiError::Internal)?)
    .bind(actor_id)
    .bind(note)
    .execute(&mut *transaction)
    .await?;

    if result.rows_affected() != 1 {
        return Err(ApiError::Conflict("The issue is no longer open."));
    }

    transaction.commit().await?;
    Ok(HttpResponse::Ok().json(json!({ "data": { "resolved": true } })))
}

// ── Tests ─────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::validate_update_body;
    use crate::routes::admin::UpdateSelectionConfig;
    use chrono::{Duration, Utc};
    use serde_json::json;

    fn make_body(opens_delta: i64, closes_delta: i64) -> UpdateSelectionConfig {
        UpdateSelectionConfig {
            opens_at: Some(Utc::now() + Duration::seconds(opens_delta)),
            closes_at: Some(Utc::now() + Duration::seconds(closes_delta)),
            target_mode: None,
            target_batches: None,
            target_students: None,
            target_terms: None,
            credit_range_policies: None,
            maximum_elective_count: None,
            group_rules: None,
        }
    }

    #[test]
    fn closes_must_be_after_opens() {
        assert!(validate_update_body(&make_body(0, 3600)).is_ok());
        assert!(validate_update_body(&make_body(3600, 0)).is_err());
        assert!(validate_update_body(&make_body(0, 0)).is_err());
    }

    #[test]
    fn target_mode_must_be_valid() {
        let mut body = make_body(0, 3600);
        body.target_mode = Some("BATCHES".into());
        assert!(validate_update_body(&body).is_ok());
        body.target_mode = Some("MAGIC".into());
        assert!(validate_update_body(&body).is_err());
    }

    #[test]
    fn credit_ranges_are_validated_without_an_elective_count() {
        let mut body = make_body(0, 3600);
        body.credit_range_policies = Some(json!({
            "default": { "minimum_credits": 18, "maximum_credits": 21 }
        }));
        assert!(validate_update_body(&body).is_ok());

        body.credit_range_policies = Some(json!({
            "default": { "minimum_credits": 22, "maximum_credits": 21 }
        }));
        assert!(validate_update_body(&body).is_err());
    }

    #[test]
    fn maximum_elective_count_must_not_be_negative() {
        let mut body = make_body(0, 3600);
        body.maximum_elective_count = Some(0);
        assert!(validate_update_body(&body).is_ok());
        body.maximum_elective_count = Some(-1);
        assert!(validate_update_body(&body).is_err());
    }
}
