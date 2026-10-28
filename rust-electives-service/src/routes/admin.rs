use actix_web::{web, HttpRequest, HttpResponse, Scope};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::Row;
use std::collections::BTreeMap;
use uuid::Uuid;

use crate::{
    auth::{require_same_origin, require_staff},
    errors::ApiError,
    state::AppState,
};

pub fn scope() -> Scope {
    web::scope("/admin")
        .route("/cycles", web::get().to(list_cycles))
        .route("/cycles", web::post().to(create_cycle))
        .route("/cycles/{cycle_id}/publish", web::post().to(publish_cycle))
        .route("/cycles/{cycle_id}/pause", web::post().to(pause_cycle))
        .route("/cycles/{cycle_id}/resume", web::post().to(resume_cycle))
        .route("/cycles/{cycle_id}/close", web::post().to(close_cycle))
        .route("/resolutions", web::get().to(list_resolutions))
        .route(
            "/resolutions/{resolution_id}/resolve",
            web::post().to(resolve_issue),
        )
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CreateCycle {
    #[serde(rename = "planningCycleId")]
    planning_cycle_id: i32,
    #[serde(rename = "academicYear")]
    academic_year: String,
    #[serde(rename = "semester")]
    semester_norm: String,
    batch: String,
    #[serde(rename = "programLevel")]
    program_level: String,
    department: Option<String>,
    #[serde(rename = "displayTitle")]
    display_title: String,
    #[serde(rename = "opensAt")]
    opens_at: DateTime<Utc>,
    #[serde(rename = "closesAt")]
    closes_at: DateTime<Utc>,
    #[serde(rename = "minimumTargetCredits", default = "default_minimum_credits")]
    minimum_target_credits: f64,
    #[serde(rename = "maximumElectiveCount")]
    maximum_elective_count: Option<i32>,
    #[serde(rename = "creditBasisStatuses", default = "default_credit_basis")]
    credit_basis_statuses: Vec<String>,
    #[serde(rename = "groupRules", default)]
    group_rules: BTreeMap<String, GroupRule>,
}

fn default_minimum_credits() -> f64 {
    18.0
}

fn default_credit_basis() -> Vec<String> {
    vec!["ALLOCATED".to_string(), "FORCED".to_string()]
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ResolveIssue {
    note: String,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct GroupRule {
    min_count: Option<i32>,
    max_count: Option<i32>,
}

pub async fn list_cycles(
    request: HttpRequest,
    state: web::Data<AppState>,
) -> Result<HttpResponse, ApiError> {
    let actor = require_staff(&request, &state)?;
    let rows = sqlx::query(
        "SELECT c.id, c.planning_cycle_id, c.academic_year, c.semester_norm,
                c.batch, c.program_level, c.department, c.display_title, c.status,
                c.opens_at, c.closes_at, c.candidate_version, c.policy_version,
                count(DISTINCT s.id) AS submission_count
         FROM app.elective_portal_cycle c
         LEFT JOIN app.elective_portal_student_submission s ON s.cycle_id = c.id
         GROUP BY c.id
         ORDER BY c.created_at DESC LIMIT 200",
    )
    .fetch_all(&state.postgres)
    .await?;
    let cycles = rows
        .iter()
        .map(|row| {
            Ok(json!({
                "id": row.try_get::<Uuid, _>("id").map_err(|_| ApiError::Internal)?,
                "planningCycleId": row.try_get::<i32, _>("planning_cycle_id").map_err(|_| ApiError::Internal)?,
                "academicYear": row.try_get::<String, _>("academic_year").map_err(|_| ApiError::Internal)?,
                "semester": row.try_get::<String, _>("semester_norm").map_err(|_| ApiError::Internal)?,
                "batch": row.try_get::<String, _>("batch").map_err(|_| ApiError::Internal)?,
                "programLevel": row.try_get::<String, _>("program_level").map_err(|_| ApiError::Internal)?,
                "department": row.try_get::<Option<String>, _>("department").map_err(|_| ApiError::Internal)?,
                "title": row.try_get::<String, _>("display_title").map_err(|_| ApiError::Internal)?,
                "status": row.try_get::<String, _>("status").map_err(|_| ApiError::Internal)?,
                "opensAt": row.try_get::<DateTime<Utc>, _>("opens_at").map_err(|_| ApiError::Internal)?,
                "closesAt": row.try_get::<DateTime<Utc>, _>("closes_at").map_err(|_| ApiError::Internal)?,
                "candidateVersion": row.try_get::<i32, _>("candidate_version").map_err(|_| ApiError::Internal)?,
                "policyVersion": row.try_get::<i32, _>("policy_version").map_err(|_| ApiError::Internal)?,
                "submissions": row.try_get::<i64, _>("submission_count").map_err(|_| ApiError::Internal)?
            }))
        })
        .collect::<Result<Vec<_>, ApiError>>()?;
    let _ = actor;
    Ok(HttpResponse::Ok().json(json!({"data": {"cycles": cycles}})))
}

async fn create_cycle(
    request: HttpRequest,
    state: web::Data<AppState>,
    body: web::Json<CreateCycle>,
) -> Result<HttpResponse, ApiError> {
    require_same_origin(&request, &state)?;
    let actor = require_staff(&request, &state)?;
    let body = body.into_inner();
    validate_create_cycle(&body)?;
    let actor_id = actor.sub.parse::<i32>().map_err(|_| {
        ApiError::Forbidden("Staff assertion must include a numeric staff identifier.")
    })?;
    let cycle_id = Uuid::new_v4();
    let policy_id = Uuid::new_v4();
    let mut transaction = state.postgres.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL SERIALIZABLE")
        .execute(&mut *transaction)
        .await?;

    let planning_year: Option<String> = sqlx::query_scalar(
        "SELECT academic_year FROM app.plan_cycle WHERE id = $1",
    )
    .bind(body.planning_cycle_id)
    .fetch_optional(&mut *transaction)
    .await?;
    if planning_year.as_deref() != Some(body.academic_year.trim()) {
        return Err(ApiError::Validation(
            "The academic year must exactly match the selected planning cycle.",
        ));
    }

    sqlx::query(
        "INSERT INTO app.elective_portal_cycle
           (id, planning_cycle_id, academic_year, semester_norm, batch, program_level,
            department, display_title, status, opens_at, closes_at,
            published_by, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'DRAFT', $9, $10, $11, $11, $11)",
    )
    .bind(cycle_id)
    .bind(body.planning_cycle_id)
    .bind(body.academic_year.trim())
    .bind(body.semester_norm.trim())
    .bind(body.batch.trim())
    .bind(&body.program_level)
    .bind(body.department.as_deref().map(str::trim).filter(|v| !v.is_empty()))
    .bind(body.display_title.trim())
    .bind(body.opens_at)
    .bind(body.closes_at)
    .bind(actor_id)
    .execute(&mut *transaction)
    .await
    .map_err(map_cycle_insert_error)?;

    sqlx::query(
        "INSERT INTO app.elective_portal_policy
           (id, cycle_id, version, program_level, minimum_target_credits,
            maximum_elective_count, credit_basis_statuses, group_rules, created_by, change_reason)
         VALUES ($1, $2, 1, $3, $4, $5, $6, $7, $8, 'Initial cycle policy')",
    )
    .bind(policy_id)
    .bind(cycle_id)
    .bind(&body.program_level)
    .bind(body.minimum_target_credits)
    .bind(body.maximum_elective_count)
    .bind(&body.credit_basis_statuses)
    .bind(serde_json::to_value(&body.group_rules).map_err(|_| ApiError::Internal)?)
    .bind(actor_id)
    .execute(&mut *transaction)
    .await?;

    let candidates = sqlx::query(
        "SELECT DISTINCT ON (batch, semester_norm, upper(btrim(course_code)), COALESCE(department, ''))
           batch, semester_norm, course_code, course_title,
           CASE WHEN btrim(credits) ~ '^[0-9]+([.][0-9]+)?$'
                THEN btrim(credits)::numeric ELSE NULL END AS parsed_credits,
           department, attribute, category
         FROM app.plan_allocation
         WHERE cycle_id = $1 AND batch = $2 AND semester_norm = $3
           AND academic_year = $4
           AND ($5::text IS NULL OR department = $5)
           AND alloc_class = 'ELECTIVE' AND status IN ('ELIGIBLE', 'SELECTED')
           AND btrim(coalesce(course_code, '')) <> ''
         ORDER BY batch, semester_norm, upper(btrim(course_code)),
                  COALESCE(department, ''), id",
    )
    .bind(body.planning_cycle_id)
    .bind(body.batch.trim())
    .bind(body.semester_norm.trim())
    .bind(body.academic_year.trim())
    .bind(body.department.as_deref().map(str::trim).filter(|v| !v.is_empty()))
    .fetch_all(&mut *transaction)
    .await?;
    if candidates.is_empty() {
        return Err(ApiError::Conflict(
            "No elective allocations match this cycle scope.",
        ));
    }
    if candidates.iter().any(|row| {
        row.try_get::<Option<sqlx::types::BigDecimal>, _>("parsed_credits")
            .map(|credits| credits.is_none())
            .unwrap_or(true)
    }) {
        return Err(ApiError::Conflict(
            "Elective candidates include invalid credits. Resolve the planning data before creating this cycle.",
        ));
    }
    for row in &candidates {
        let tags = json!([{
            "attribute": row.try_get::<Option<String>, _>("attribute").map_err(|_| ApiError::Internal)?,
            "category": row.try_get::<Option<String>, _>("category").map_err(|_| ApiError::Internal)?
        }]);
        sqlx::query(
            "INSERT INTO app.elective_portal_candidate_snapshot
               (id, cycle_id, candidate_version, source_cycle_id, batch, semester_norm,
                course_code, course_title, credits, department, attribute, category,
                candidate_tags, source_metadata)
             VALUES ($1, $2, 1, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, '{}'::jsonb)",
        )
        .bind(Uuid::new_v4())
        .bind(cycle_id)
        .bind(body.planning_cycle_id)
        .bind(body.batch.trim())
        .bind(body.semester_norm.trim())
        .bind(row.try_get::<String, _>("course_code").map_err(|_| ApiError::Internal)?)
        .bind(row.try_get::<Option<String>, _>("course_title").map_err(|_| ApiError::Internal)?)
        .bind(row.try_get::<sqlx::types::BigDecimal, _>("parsed_credits").map_err(|_| ApiError::Internal)?)
        .bind(row.try_get::<Option<String>, _>("department").map_err(|_| ApiError::Internal)?)
        .bind(row.try_get::<Option<String>, _>("attribute").map_err(|_| ApiError::Internal)?)
        .bind(row.try_get::<Option<String>, _>("category").map_err(|_| ApiError::Internal)?)
        .bind(tags)
        .execute(&mut *transaction)
        .await?;
    }
    let candidates = i64::try_from(candidates.len()).map_err(|_| ApiError::Internal)?;

    let unresolved = sqlx::query(
        "SELECT DISTINCT a.batch, a.semester_norm, a.course_code
         FROM app.plan_allocation a
         LEFT JOIN app.plan_course_decision d
           ON d.cycle_id = a.cycle_id AND d.batch = a.batch
          AND d.semester_norm = a.semester_norm
          AND upper(btrim(d.course_code)) = upper(btrim(a.course_code))
         WHERE a.cycle_id = $1 AND a.batch = $2 AND a.semester_norm = $3
           AND a.academic_year = $4
           AND ($5::text IS NULL OR a.department = $5)
           AND a.alloc_class = 'ELECTIVE' AND a.status = 'ELIGIBLE'
           AND d.id IS NULL
         ORDER BY a.course_code",
    )
    .bind(body.planning_cycle_id)
    .bind(body.batch.trim())
    .bind(body.semester_norm.trim())
    .bind(body.academic_year.trim())
    .bind(body.department.as_deref().map(str::trim).filter(|v| !v.is_empty()))
    .fetch_all(&mut *transaction)
    .await?;
    for issue in unresolved {
        sqlx::query(
            "INSERT INTO app.elective_portal_course_resolution
               (id, planning_cycle_id, batch, semester_norm, course_code, issue_code)
             VALUES ($1, $2, $3, $4, $5, 'MISSING_COURSE_DECISION')
             ON CONFLICT (planning_cycle_id, batch, semester_norm, course_code, issue_code)
             DO UPDATE SET last_seen_at = now(),
               status = CASE WHEN app.elective_portal_course_resolution.status = 'RESOLVED'
                 THEN 'OPEN' ELSE app.elective_portal_course_resolution.status END",
        )
        .bind(Uuid::new_v4())
        .bind(body.planning_cycle_id)
        .bind(issue.try_get::<String, _>("batch").map_err(|_| ApiError::Internal)?)
        .bind(issue.try_get::<String, _>("semester_norm").map_err(|_| ApiError::Internal)?)
        .bind(issue.try_get::<String, _>("course_code").map_err(|_| ApiError::Internal)?)
        .execute(&mut *transaction)
        .await?;
    }

    sqlx::query(
        "INSERT INTO app.elective_portal_audit_event
           (id, actor_type, actor_key, action, target_type, target_id, cycle_id, metadata)
         VALUES ($1, 'ADMIN', $2, 'CYCLE_CREATED', 'CYCLE', $3, $4, $5)",
    )
    .bind(Uuid::new_v4())
    .bind(actor.sub)
    .bind(cycle_id.to_string())
    .bind(cycle_id)
    .bind(json!({"candidateCount": candidates, "policyVersion": 1}))
    .execute(&mut *transaction)
    .await?;
    transaction.commit().await?;

    Ok(HttpResponse::Created().json(json!({
        "data": {"cycleId": cycle_id, "status": "DRAFT", "candidateCount": candidates}
    })))
}

async fn publish_cycle(
    request: HttpRequest,
    state: web::Data<AppState>,
    cycle_id: web::Path<Uuid>,
) -> Result<HttpResponse, ApiError> {
    require_same_origin(&request, &state)?;
    let actor = require_staff(&request, &state)?;
    let actor_id = actor.sub.parse::<i32>().map_err(|_| {
        ApiError::Forbidden("Staff assertion must include a numeric staff identifier.")
    })?;
    let cycle_id = cycle_id.into_inner();
    let mut transaction = state.postgres.begin().await?;
    let row = sqlx::query(
        "SELECT planning_cycle_id, academic_year, batch, semester_norm, department, status
         FROM app.elective_portal_cycle WHERE id = $1 FOR UPDATE",
    )
    .bind(cycle_id)
    .fetch_optional(&mut *transaction)
    .await?
    .ok_or(ApiError::NotFound("Cycle not found."))?;
    let cycle_status: String = row.try_get("status").map_err(|_| ApiError::Internal)?;
    if cycle_status != "DRAFT" {
        return Err(ApiError::Conflict("Only a draft cycle can be published."));
    }
    let missing_decisions: i64 = sqlx::query_scalar(
        "SELECT count(DISTINCT (a.batch, a.semester_norm, a.course_code))
         FROM app.plan_allocation a
         LEFT JOIN app.plan_course_decision d
           ON d.cycle_id = a.cycle_id AND d.batch = a.batch
          AND d.semester_norm = a.semester_norm
          AND upper(btrim(d.course_code)) = upper(btrim(a.course_code))
         WHERE a.cycle_id = $1 AND a.batch = $2 AND a.semester_norm = $3
           AND a.alloc_class = 'ELECTIVE' AND a.status = 'ELIGIBLE'
           AND a.academic_year = $4
           AND ($5::text IS NULL OR a.department = $5)
           AND d.id IS NULL",
    )
    .bind(row.try_get::<i32, _>("planning_cycle_id").map_err(|_| ApiError::Internal)?)
    .bind(row.try_get::<String, _>("batch").map_err(|_| ApiError::Internal)?)
    .bind(row.try_get::<String, _>("semester_norm").map_err(|_| ApiError::Internal)?)
    .bind(row.try_get::<String, _>("academic_year").map_err(|_| ApiError::Internal)?)
    .bind(row.try_get::<Option<String>, _>("department").map_err(|_| ApiError::Internal)?)
    .fetch_one(&mut *transaction)
    .await?;
    if missing_decisions > 0 {
        return Err(ApiError::Conflict(
            "Resolve missing course decisions before publishing this cycle.",
        ));
    }

    sqlx::query(
        "UPDATE app.elective_portal_policy SET status = 'PUBLISHED'
         WHERE cycle_id = $1 AND version = 1 AND status = 'DRAFT'",
    )
    .bind(cycle_id)
    .execute(&mut *transaction)
    .await?;
    sqlx::query(
        "UPDATE app.elective_portal_cycle
         SET status = 'PUBLISHED', published_at = now(), published_by = $2,
             updated_by = $2, updated_at = now(), row_version = row_version + 1
         WHERE id = $1",
    )
    .bind(cycle_id)
    .bind(actor_id)
    .execute(&mut *transaction)
    .await?;
    sqlx::query(
        "INSERT INTO app.elective_portal_audit_event
           (id, actor_type, actor_key, action, target_type, target_id, cycle_id)
         VALUES ($1, 'ADMIN', $2, 'CYCLE_PUBLISHED', 'CYCLE', $3, $4)",
    )
    .bind(Uuid::new_v4())
    .bind(actor.sub)
    .bind(cycle_id.to_string())
    .bind(cycle_id)
    .execute(&mut *transaction)
    .await?;
    transaction.commit().await?;
    Ok(HttpResponse::Ok().json(json!({"data": {"cycleId": cycle_id, "status": "PUBLISHED"}})))
}

async fn pause_cycle(
    request: HttpRequest,
    state: web::Data<AppState>,
    cycle_id: web::Path<Uuid>,
) -> Result<HttpResponse, ApiError> {
    transition_cycle(&request, &state, cycle_id.into_inner(), "PAUSED", &["PUBLISHED", "OPEN"])
        .await
}

async fn resume_cycle(
    request: HttpRequest,
    state: web::Data<AppState>,
    cycle_id: web::Path<Uuid>,
) -> Result<HttpResponse, ApiError> {
    let cycle_id = cycle_id.into_inner();
    let opens_at: Option<DateTime<Utc>> = sqlx::query_scalar(
        "SELECT opens_at FROM app.elective_portal_cycle WHERE id = $1 AND status = 'PAUSED'",
    )
    .bind(cycle_id)
    .fetch_optional(&state.postgres)
    .await?;
    let opens_at = opens_at.ok_or(ApiError::Conflict("Only a paused cycle can be resumed."))?;
    let next_status = if opens_at <= Utc::now() { "OPEN" } else { "PUBLISHED" };
    transition_cycle(
        &request,
        &state,
        cycle_id,
        next_status,
        &["PAUSED"],
    )
    .await
}

async fn close_cycle(
    request: HttpRequest,
    state: web::Data<AppState>,
    cycle_id: web::Path<Uuid>,
) -> Result<HttpResponse, ApiError> {
    transition_cycle(
        &request,
        &state,
        cycle_id.into_inner(),
        "CLOSED",
        &["PUBLISHED", "OPEN", "PAUSED"],
    )
    .await
}

async fn transition_cycle(
    request: &HttpRequest,
    state: &web::Data<AppState>,
    cycle_id: Uuid,
    next_status: &str,
    allowed_current: &[&str],
) -> Result<HttpResponse, ApiError> {
    require_same_origin(request, state)?;
    let actor = require_staff(request, state)?;
    let mut transaction = state.postgres.begin().await?;
    let current_status: Option<String> = sqlx::query_scalar(
        "SELECT status FROM app.elective_portal_cycle WHERE id = $1 FOR UPDATE",
    )
    .bind(cycle_id)
    .fetch_optional(&mut *transaction)
    .await?;
    let current_status = current_status.ok_or(ApiError::NotFound("Cycle not found."))?;
    if !allowed_current.contains(&current_status.as_str()) {
        return Err(ApiError::Conflict("This cycle cannot make that status transition."));
    }
    if next_status == "OPEN" {
        let is_within_window: bool = sqlx::query_scalar(
            "SELECT opens_at <= now() AND closes_at > now()
             FROM app.elective_portal_cycle WHERE id = $1",
        )
        .bind(cycle_id)
        .fetch_one(&mut *transaction)
        .await?;
        if !is_within_window {
            return Err(ApiError::Conflict("The cycle is outside its configured window."));
        }
    }
    sqlx::query(
        "UPDATE app.elective_portal_cycle
         SET status = $2, updated_at = now(), row_version = row_version + 1
         WHERE id = $1",
    )
    .bind(cycle_id)
    .bind(next_status)
    .execute(&mut *transaction)
    .await?;
    sqlx::query(
        "INSERT INTO app.elective_portal_audit_event
           (id, actor_type, actor_key, action, target_type, target_id, cycle_id, metadata)
         VALUES ($1, 'ADMIN', $2, 'CYCLE_STATUS_CHANGED', 'CYCLE', $3, $4, $5)",
    )
    .bind(Uuid::new_v4())
    .bind(actor.sub)
    .bind(cycle_id.to_string())
    .bind(cycle_id)
    .bind(json!({"from": current_status, "to": next_status}))
    .execute(&mut *transaction)
    .await?;
    transaction.commit().await?;
    Ok(HttpResponse::Ok().json(json!({"data": {"cycleId": cycle_id, "status": next_status}})))
}

async fn list_resolutions(
    request: HttpRequest,
    state: web::Data<AppState>,
) -> Result<HttpResponse, ApiError> {
    let _actor = require_staff(&request, &state)?;
    let rows = sqlx::query(
        "SELECT id, planning_cycle_id, batch, semester_norm, course_code, issue_code,
                status, first_seen_at, last_seen_at, resolution_note
         FROM app.elective_portal_course_resolution
         WHERE status = 'OPEN' ORDER BY last_seen_at DESC LIMIT 500",
    )
    .fetch_all(&state.postgres)
    .await?;
    let issues = rows
        .iter()
        .map(|row| {
            Ok(json!({
                "id": row.try_get::<Uuid, _>("id").map_err(|_| ApiError::Internal)?,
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
    Ok(HttpResponse::Ok().json(json!({"data": {"issues": issues}})))
}

async fn resolve_issue(
    request: HttpRequest,
    state: web::Data<AppState>,
    resolution_id: web::Path<Uuid>,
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
    .bind(issue.try_get::<Uuid, _>("id").map_err(|_| ApiError::Internal)?)
    .bind(actor_id)
    .bind(note)
    .execute(&mut *transaction)
    .await?;
    if result.rows_affected() != 1 {
        return Err(ApiError::Conflict("The issue is no longer open."));
    }
    sqlx::query(
        "INSERT INTO app.elective_portal_audit_event
           (id, actor_type, actor_key, action, target_type, target_id, metadata)
         VALUES ($1, 'ADMIN', $2, 'COURSE_ISSUE_RESOLVED', 'COURSE_RESOLUTION', $3, $4)",
    )
    .bind(Uuid::new_v4())
    .bind(actor.sub)
    .bind(issue.try_get::<Uuid, _>("id").map_err(|_| ApiError::Internal)?.to_string())
    .bind(json!({"note": note}))
    .execute(&mut *transaction)
    .await?;
    transaction.commit().await?;
    Ok(HttpResponse::Ok().json(json!({"data": {"resolved": true}})))
}

fn validate_create_cycle(body: &CreateCycle) -> Result<(), ApiError> {
    if !valid_academic_year(&body.academic_year) {
        return Err(ApiError::Validation(
            "Academic year must use the exact YYYY-YY format.",
        ));
    }
    if body.batch.trim().is_empty()
        || body.semester_norm.trim().is_empty()
        || body.display_title.trim().is_empty()
        || body.department.as_deref().is_some_and(|value| value.len() > 200)
    {
        return Err(ApiError::Validation("Complete all required cycle fields."));
    }
    if !matches!(
        body.program_level.as_str(),
        "UG" | "BDES" | "PG" | "MSC"
    ) {
        return Err(ApiError::Validation("Choose a supported program level."));
    }
    if body.opens_at >= body.closes_at
        || !body.minimum_target_credits.is_finite()
        || body.minimum_target_credits < 0.0
        || !matches!(body.maximum_elective_count, Some(count) if count > 0)
    {
        return Err(ApiError::Validation("Cycle policy or time window is invalid."));
    }
    if body.credit_basis_statuses.iter().any(|status| {
        !matches!(
            status.as_str(),
            "ALLOCATED" | "ELIGIBLE" | "SELECTED" | "FORCED" | "BLOCKED_NEGATIVE" | "REMOVED"
        )
    }) {
        return Err(ApiError::Validation("Credit basis contains an invalid status."));
    }
    for (tag, rule) in &body.group_rules {
        if tag.trim().is_empty()
            || tag.len() > 100
            || rule.min_count.is_some_and(|count| count < 0)
            || rule.max_count.is_some_and(|count| count < 0)
            || matches!((rule.min_count, rule.max_count), (Some(min), Some(max)) if min > max)
        {
            return Err(ApiError::Validation("An elective group rule is invalid."));
        }
    }
    Ok(())
}

fn valid_academic_year(year: &str) -> bool {
    let bytes = year.as_bytes();
    if bytes.len() != 7
        || bytes[4] != b'-'
        || !bytes[..4].iter().all(u8::is_ascii_digit)
        || !bytes[5..].iter().all(u8::is_ascii_digit)
    {
        return false;
    }
    let Ok(start) = year[..4].parse::<u16>() else {
        return false;
    };
    start > 0
        && start < 9999
        && year[5..] == format!("{:02}", (start + 1) % 100)
}

fn map_cycle_insert_error(error: sqlx::Error) -> ApiError {
    if let sqlx::Error::Database(database_error) = &error {
        if database_error.code().as_deref() == Some("23505") {
            return ApiError::Conflict(
                "An active cycle already exists for this planning scope.",
            );
        }

    }
    ApiError::from(error)
}

#[cfg(test)]
mod tests {
    use super::valid_academic_year;

    #[test]
    fn academic_year_requires_exact_consecutive_yyyy_yy() {
        for year in ["2025-26", "1999-00", "2099-00"] {
            assert!(valid_academic_year(year), "{year}");
        }
        for year in [
            " 2025-26",
            "2025-26 ",
            "2025/26",
            "2025-2026",
            "2025-27",
            "0000-01",
            "9999-00",
        ] {
            assert!(!valid_academic_year(year), "{year}");
        }
    }
}
