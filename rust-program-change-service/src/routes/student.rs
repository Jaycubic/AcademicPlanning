use actix_web::{web, HttpRequest, HttpResponse, Scope};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::HashSet;
use uuid::Uuid;

use crate::{
    audit, auth, decision,
    domain::{Proposal, Snapshot},
    errors::ApiError,
    snapshot,
    state::AppState,
    workflow,
};

pub fn scope() -> Scope {
    web::scope("/student")
        .route("/me", web::get().to(me))
        .route("/options", web::get().to(options))
        .route("/preview", web::post().to(preview))
        .route("/requests", web::post().to(create_request))
        .route("/requests", web::get().to(list_requests))
        .route("/requests/{id}", web::get().to(get_request))
        .route("/requests/{id}/withdraw", web::post().to(withdraw))
}

#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct WindowSummary {
    pub id: Uuid,
    pub title: String,
    pub academic_year: String,
    pub opens_at: chrono::DateTime<chrono::Utc>,
    pub closes_at: chrono::DateTime<chrono::Utc>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MeResponse {
    window: Option<WindowSummary>,
    snapshot: Snapshot,
    pending_request_id: Option<Uuid>,
}

async fn active_window(pool: &sqlx::PgPool) -> Result<Option<WindowSummary>, ApiError> {
    let window = sqlx::query_as::<_, WindowSummary>(
        "SELECT id, title, academic_year, opens_at, closes_at
         FROM app.pc_window
         WHERE status = 'OPEN' AND now() BETWEEN opens_at AND closes_at
         ORDER BY opens_at DESC
         LIMIT 1",
    )
    .fetch_optional(pool)
    .await?;
    Ok(window)
}

async fn me(request: HttpRequest, state: web::Data<AppState>) -> Result<HttpResponse, ApiError> {
    let session = auth::require_student_session(&request, &state).await?;
    let window = active_window(&state.postgres).await?;
    let academic_year = window
        .as_ref()
        .map(|w| w.academic_year.as_str())
        .unwrap_or("");
    let (snapshot, _) =
        snapshot::build_snapshot(&state.postgres, &session.student_id, academic_year).await?;

    let pending_request_id = sqlx::query_scalar::<_, Uuid>(
        "SELECT id FROM app.pc_request WHERE student_id = $1 AND status = 'PENDING' LIMIT 1",
    )
    .bind(&session.student_id)
    .fetch_optional(&state.postgres)
    .await?;

    Ok(HttpResponse::Ok()
        .insert_header(("Cache-Control", "no-store"))
        .json(json!({
            "data": MeResponse {
                window,
                snapshot,
                pending_request_id,
            }
        })))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OptionsResponse {
    majors: Vec<String>,
    minors: Vec<String>,
    current_year: Option<i32>,
}

async fn options(
    request: HttpRequest,
    state: web::Data<AppState>,
) -> Result<HttpResponse, ApiError> {
    let session = auth::require_student_session(&request, &state).await?;
    let (_, batch_key) = snapshot::load_profile(&state.postgres, &session.student_id)
        .await?
        .ok_or(ApiError::NotFound("Student record not found"))?;

    let majors = snapshot::load_catalogue(&state.postgres, &batch_key, "MAJOR").await?;
    let minors = snapshot::load_catalogue(&state.postgres, &batch_key, "MINOR").await?;

    let window = active_window(&state.postgres).await?;
    let current_year = if let Some(w) = window {
        snapshot::load_current_year(&state.postgres, &batch_key, &w.academic_year).await?
    } else {
        None
    };

    Ok(HttpResponse::Ok()
        .insert_header(("Cache-Control", "no-store"))
        .json(json!({
            "data": OptionsResponse {
                majors,
                minors,
                current_year,
            }
        })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PreviewBody {
    change_type: String,
    requested_major: Option<String>,
    requested_minor: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PreviewResponse {
    proposal: Proposal,
}

async fn preview(
    request: HttpRequest,
    state: web::Data<AppState>,
    body: web::Json<PreviewBody>,
) -> Result<HttpResponse, ApiError> {
    let session = auth::require_student_session(&request, &state).await?;
    let window = active_window(&state.postgres)
        .await?
        .ok_or(ApiError::Conflict(
            "Program change requests are currently closed",
        ))?;

    let (profile, batch_key) = snapshot::load_profile(&state.postgres, &session.student_id)
        .await?
        .ok_or(ApiError::NotFound("Student record not found"))?;

    let (req_major, req_minor) = workflow::validate_choice(
        &body.change_type,
        body.requested_major.as_deref(),
        body.requested_minor.as_deref(),
        profile.major.as_deref(),
        profile.minor.as_deref(),
    )?;

    let (snapshot_data, _) =
        snapshot::build_snapshot(&state.postgres, &session.student_id, &window.academic_year)
            .await?;

    let completed_codes: HashSet<String> = snapshot_data
        .completed
        .iter()
        .map(|c| c.course_code.to_uppercase())
        .collect();
    let enrolled_codes: HashSet<String> = snapshot_data
        .enrolled
        .iter()
        .map(|c| c.course_code.to_uppercase())
        .collect();

    let proposal = snapshot::build_proposal(
        &state.postgres,
        &batch_key,
        snapshot_data.student.current_year,
        &completed_codes,
        &enrolled_codes,
        req_major.as_deref(),
        req_minor.as_deref(),
    )
    .await?;

    Ok(HttpResponse::Ok()
        .insert_header(("Cache-Control", "no-store"))
        .json(json!({
            "data": PreviewResponse {
                proposal
            }
        })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CreateBody {
    change_type: String,
    requested_major: Option<String>,
    requested_minor: Option<String>,
    reason: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CreateResponse {
    id: Uuid,
    request_no: String,
}

#[derive(sqlx::FromRow)]
struct PolicyStepDbRow {
    step_order: i32,
    name: String,
    pool_id: Uuid,
    pool_name: String,
    rule_type: String,
    required_count: Option<i32>,
    percent: Option<i32>,
    final_authority: bool,
}

async fn create_request(
    request: HttpRequest,
    state: web::Data<AppState>,
    body: web::Json<CreateBody>,
) -> Result<HttpResponse, ApiError> {
    let session = auth::require_student_session(&request, &state).await?;

    // 1. Window must be open
    let window_row = sqlx::query_as::<_, (Uuid, String, Uuid)>(
        "SELECT id, academic_year, policy_id
         FROM app.pc_window
         WHERE status = 'OPEN' AND now() BETWEEN opens_at AND closes_at
         ORDER BY opens_at DESC
         LIMIT 1",
    )
    .fetch_optional(&state.postgres)
    .await?
    .ok_or(ApiError::Conflict(
        "Program change requests are currently closed",
    ))?;

    let window_id = window_row.0;
    let academic_year = window_row.1;
    let policy_id = window_row.2;

    // 2. Reason length 10..=2000
    let reason = body.reason.trim();
    if reason.len() < 10 || reason.len() > 2000 {
        return Err(ApiError::Validation(
            "Please explain your reason (10–2000 characters)",
        ));
    }

    // 3. Validate choice, snapshot, proposal
    let (profile, batch_key) = snapshot::load_profile(&state.postgres, &session.student_id)
        .await?
        .ok_or(ApiError::NotFound("Student record not found"))?;

    let (req_major, req_minor) = workflow::validate_choice(
        &body.change_type,
        body.requested_major.as_deref(),
        body.requested_minor.as_deref(),
        profile.major.as_deref(),
        profile.minor.as_deref(),
    )?;

    let (snapshot_data, _) =
        snapshot::build_snapshot(&state.postgres, &session.student_id, &academic_year).await?;

    let completed_codes: HashSet<String> = snapshot_data
        .completed
        .iter()
        .map(|c| c.course_code.to_uppercase())
        .collect();
    let enrolled_codes: HashSet<String> = snapshot_data
        .enrolled
        .iter()
        .map(|c| c.course_code.to_uppercase())
        .collect();

    let proposal = snapshot::build_proposal(
        &state.postgres,
        &batch_key,
        snapshot_data.student.current_year,
        &completed_codes,
        &enrolled_codes,
        req_major.as_deref(),
        req_minor.as_deref(),
    )
    .await?;

    let mut tx = state.postgres.begin().await?;

    // 4. Load policy steps
    let policy_active = sqlx::query_scalar::<_, (bool, String)>(
        "SELECT is_active, name FROM app.pc_policy WHERE id = $1",
    )
    .bind(policy_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(ApiError::Conflict("Approval chain is not configured"))?;

    if !policy_active.0 {
        return Err(ApiError::Conflict("Approval chain is not configured"));
    }
    let policy_name = policy_active.1;

    let step_rows = sqlx::query_as::<_, PolicyStepDbRow>(
        "SELECT s.step_order, s.name, s.pool_id, p.name AS pool_name, s.rule_type, s.required_count, s.percent, s.final_authority
         FROM app.pc_policy_step s
         JOIN app.pc_pool p ON p.id = s.pool_id
         WHERE s.policy_id = $1
         ORDER BY s.step_order",
    )
    .bind(policy_id)
    .fetch_all(&mut *tx)
    .await?;

    if step_rows.is_empty() {
        return Err(ApiError::Conflict("Approval chain is not configured"));
    }

    // 5. For each step load members and compute required count
    let mut frozen_steps = Vec::new();
    for step in step_rows {
        let members: Vec<i32> = sqlx::query_scalar(
            "SELECT m.user_id
             FROM app.pc_pool_member m
             JOIN app.users u ON u.id = m.user_id
             WHERE m.pool_id = $1 AND u.is_active = true
             ORDER BY m.user_id",
        )
        .bind(step.pool_id)
        .fetch_all(&mut *tx)
        .await?;

        if members.is_empty() {
            return Err(ApiError::Conflict(
                "Approval chain is incomplete: a step has no active approvers",
            ));
        }

        let rule = decision::RuleType::parse(&step.rule_type).ok_or(ApiError::Internal)?;
        let required = decision::required_approvals(
            rule,
            members.len() as u32,
            step.required_count.map(|c| c as u32),
            step.percent.map(|p| p as u32),
        ) as i32;

        frozen_steps.push((step, members, required));
    }

    // 6. Generate request_no
    let nextval: i64 = sqlx::query_scalar("SELECT nextval('app.pc_request_no_seq')")
        .fetch_one(&mut *tx)
        .await?;
    let year_of_now = chrono::Utc::now().format("%Y");
    let request_no = format!("PC-{}-{:06}", year_of_now, nextval);
    let request_id = Uuid::new_v4();

    // 7. Insert pc_request
    let insert_result = sqlx::query(
        "INSERT INTO app.pc_request (
            id, request_no, window_id, student_id, student_name, student_email,
            batch, current_year, change_type, current_major, current_secondary_major,
            current_minor, requested_major, requested_minor, reason, snapshot, proposal,
            policy_id, policy_name, status, current_step_order, submitted_at
         ) VALUES (
            $1, $2, $3, $4, $5, $6,
            $7, $8, $9, $10, $11,
            $12, $13, $14, $15, $16, $17,
            $18, $19, 'PENDING', 1, now()
         )",
    )
    .bind(request_id)
    .bind(&request_no)
    .bind(window_id)
    .bind(&session.student_id)
    .bind(&snapshot_data.student.name)
    .bind(&snapshot_data.student.email)
    .bind(&snapshot_data.student.batch)
    .bind(snapshot_data.student.current_year)
    .bind(&body.change_type)
    .bind(&snapshot_data.student.major)
    .bind(&snapshot_data.student.secondary_major)
    .bind(&snapshot_data.student.minor)
    .bind(&req_major)
    .bind(&req_minor)
    .bind(reason)
    .bind(serde_json::to_value(&snapshot_data).map_err(|_| ApiError::Internal)?)
    .bind(serde_json::to_value(&proposal).map_err(|_| ApiError::Internal)?)
    .bind(policy_id)
    .bind(&policy_name)
    .execute(&mut *tx)
    .await;

    match insert_result {
        Ok(_) => {}
        Err(sqlx::Error::Database(ref e)) if e.code().as_deref() == Some("23505") => {
            return Err(ApiError::Conflict("You already have a pending request"));
        }
        Err(e) => return Err(e.into()),
    }

    // 8. Insert pc_request_step rows
    for (step, members, required) in frozen_steps {
        let (state_str, started_at) = if step.step_order == 1 {
            ("ACTIVE", Some(chrono::Utc::now()))
        } else {
            ("WAITING", None)
        };

        sqlx::query(
            "INSERT INTO app.pc_request_step (
                request_id, step_order, name, rule_type, percent, required_count,
                final_authority, pool_id, pool_name, member_ids, state, started_at
             ) VALUES (
                $1, $2, $3, $4, $5, $6,
                $7, $8, $9, $10, $11, $12
             )",
        )
        .bind(request_id)
        .bind(step.step_order)
        .bind(&step.name)
        .bind(&step.rule_type)
        .bind(step.percent)
        .bind(required)
        .bind(step.final_authority)
        .bind(step.pool_id)
        .bind(&step.pool_name)
        .bind(&members)
        .bind(state_str)
        .bind(started_at)
        .execute(&mut *tx)
        .await?;
    }

    // 9. Audit log
    audit::log_event(
        &mut tx,
        Some(request_id),
        "STUDENT",
        &session.student_id,
        "REQUEST_SUBMITTED",
        json!({ "requestNo": request_no }),
    )
    .await?;

    audit::log_event(
        &mut tx,
        Some(request_id),
        "STUDENT",
        &session.student_id,
        "STEP_ACTIVATED",
        json!({ "stepOrder": 1 }),
    )
    .await?;

    // 10. Commit and respond 201
    tx.commit().await?;

    Ok(HttpResponse::Created()
        .insert_header(("Cache-Control", "no-store"))
        .json(json!({
            "data": CreateResponse {
                id: request_id,
                request_no,
            }
        })))
}

#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct RequestSummary {
    pub id: Uuid,
    pub request_no: String,
    pub change_type: String,
    pub requested_major: Option<String>,
    pub requested_minor: Option<String>,
    pub status: String,
    pub submitted_at: chrono::DateTime<chrono::Utc>,
    pub decided_at: Option<chrono::DateTime<chrono::Utc>>,
}

async fn list_requests(
    request: HttpRequest,
    state: web::Data<AppState>,
) -> Result<HttpResponse, ApiError> {
    let session = auth::require_student_session(&request, &state).await?;
    let rows = sqlx::query_as::<_, RequestSummary>(
        "SELECT id, request_no, change_type, requested_major, requested_minor, status, submitted_at, decided_at
         FROM app.pc_request
         WHERE student_id = $1
         ORDER BY submitted_at DESC
         LIMIT 50",
    )
    .bind(&session.student_id)
    .fetch_all(&state.postgres)
    .await?;

    Ok(HttpResponse::Ok()
        .insert_header(("Cache-Control", "no-store"))
        .json(json!({ "data": rows })))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StepStudentSummary {
    pub step_order: i32,
    pub name: String,
    pub pool_name: String,
    pub rule_type: String,
    pub percent: Option<i32>,
    pub required_count: i32,
    pub final_authority: bool,
    pub state: String,
    pub approvals: i64,
    pub rejections: i64,
    pub pool_size: i32,
}

#[derive(sqlx::FromRow)]
struct StepStudentDbRow {
    step_order: i32,
    name: String,
    pool_name: String,
    rule_type: String,
    percent: Option<i32>,
    required_count: i32,
    final_authority: bool,
    state: String,
    pool_size: Option<i32>,
    approvals: Option<i64>,
    rejections: Option<i64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RequestDetailStudent {
    pub id: Uuid,
    pub request_no: String,
    pub window_id: Uuid,
    pub student_id: String,
    pub student_name: Option<String>,
    pub student_email: Option<String>,
    pub batch: String,
    pub current_year: Option<i32>,
    pub change_type: String,
    pub current_major: Option<String>,
    pub current_secondary_major: Option<String>,
    pub current_minor: Option<String>,
    pub requested_major: Option<String>,
    pub requested_minor: Option<String>,
    pub reason: String,
    pub snapshot: Snapshot,
    pub proposal: Proposal,
    pub status: String,
    pub current_step_order: Option<i32>,
    pub submitted_at: chrono::DateTime<chrono::Utc>,
    pub decided_at: Option<chrono::DateTime<chrono::Utc>>,
    pub decided_by: Option<i32>,
    pub decision_note: Option<String>,
    pub applied_at: Option<chrono::DateTime<chrono::Utc>>,
    pub applied_by: Option<i32>,
    pub applied_note: Option<String>,
    pub steps: Vec<StepStudentSummary>,
}

#[derive(sqlx::FromRow)]
struct RequestDbRow {
    id: Uuid,
    request_no: String,
    window_id: Uuid,
    student_id: String,
    student_name: Option<String>,
    student_email: Option<String>,
    batch: String,
    current_year: Option<i32>,
    change_type: String,
    current_major: Option<String>,
    current_secondary_major: Option<String>,
    current_minor: Option<String>,
    requested_major: Option<String>,
    requested_minor: Option<String>,
    reason: String,
    snapshot: serde_json::Value,
    proposal: serde_json::Value,
    status: String,
    current_step_order: Option<i32>,
    submitted_at: chrono::DateTime<chrono::Utc>,
    decided_at: Option<chrono::DateTime<chrono::Utc>>,
    decided_by: Option<i32>,
    decision_note: Option<String>,
    applied_at: Option<chrono::DateTime<chrono::Utc>>,
    applied_by: Option<i32>,
    applied_note: Option<String>,
}

async fn get_request(
    request: HttpRequest,
    state: web::Data<AppState>,
    path: web::Path<Uuid>,
) -> Result<HttpResponse, ApiError> {
    let session = auth::require_student_session(&request, &state).await?;
    let request_id = path.into_inner();

    let req_row = sqlx::query_as::<_, RequestDbRow>(
        "SELECT id, request_no, window_id, student_id, student_name, student_email,
                batch, current_year, change_type, current_major, current_secondary_major,
                current_minor, requested_major, requested_minor, reason, snapshot, proposal,
                status, current_step_order, submitted_at, decided_at, decided_by, decision_note,
                applied_at, applied_by, applied_note
         FROM app.pc_request
         WHERE id = $1 AND student_id = $2",
    )
    .bind(request_id)
    .bind(&session.student_id)
    .fetch_optional(&state.postgres)
    .await?
    .ok_or(ApiError::NotFound("Request not found"))?;

    let step_rows = sqlx::query_as::<_, StepStudentDbRow>(
        "SELECT s.step_order, s.name, s.pool_name, s.rule_type, s.percent, s.required_count,
                s.final_authority, s.state, cardinality(s.member_ids) AS pool_size,
                COALESCE((SELECT count(*) FILTER (WHERE decision='APPROVE') FROM app.pc_vote v WHERE v.step_id = s.id), 0) AS approvals,
                COALESCE((SELECT count(*) FILTER (WHERE decision='REJECT') FROM app.pc_vote v WHERE v.step_id = s.id), 0) AS rejections
         FROM app.pc_request_step s
         WHERE s.request_id = $1
         ORDER BY s.step_order",
    )
    .bind(request_id)
    .fetch_all(&state.postgres)
    .await?;

    let steps = step_rows
        .into_iter()
        .map(|s| StepStudentSummary {
            step_order: s.step_order,
            name: s.name,
            pool_name: s.pool_name,
            rule_type: s.rule_type,
            percent: s.percent,
            required_count: s.required_count,
            final_authority: s.final_authority,
            state: s.state,
            approvals: s.approvals.unwrap_or(0),
            rejections: s.rejections.unwrap_or(0),
            pool_size: s.pool_size.unwrap_or(0),
        })
        .collect();

    let snapshot: Snapshot =
        serde_json::from_value(req_row.snapshot).map_err(|_| ApiError::Internal)?;
    let proposal: Proposal =
        serde_json::from_value(req_row.proposal).map_err(|_| ApiError::Internal)?;

    let detail = RequestDetailStudent {
        id: req_row.id,
        request_no: req_row.request_no,
        window_id: req_row.window_id,
        student_id: req_row.student_id,
        student_name: req_row.student_name,
        student_email: req_row.student_email,
        batch: req_row.batch,
        current_year: req_row.current_year,
        change_type: req_row.change_type,
        current_major: req_row.current_major,
        current_secondary_major: req_row.current_secondary_major,
        current_minor: req_row.current_minor,
        requested_major: req_row.requested_major,
        requested_minor: req_row.requested_minor,
        reason: req_row.reason,
        snapshot,
        proposal,
        status: req_row.status,
        current_step_order: req_row.current_step_order,
        submitted_at: req_row.submitted_at,
        decided_at: req_row.decided_at,
        decided_by: req_row.decided_by,
        decision_note: req_row.decision_note,
        applied_at: req_row.applied_at,
        applied_by: req_row.applied_by,
        applied_note: req_row.applied_note,
        steps,
    };

    Ok(HttpResponse::Ok()
        .insert_header(("Cache-Control", "no-store"))
        .json(json!({ "data": detail })))
}

async fn withdraw(
    request: HttpRequest,
    state: web::Data<AppState>,
    path: web::Path<Uuid>,
) -> Result<HttpResponse, ApiError> {
    let session = auth::require_student_session(&request, &state).await?;
    let request_id = path.into_inner();

    let mut tx = state.postgres.begin().await?;

    let row = sqlx::query_as::<_, (String, String)>(
        "SELECT status, student_id
         FROM app.pc_request
         WHERE id = $1
         FOR UPDATE",
    )
    .bind(request_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(ApiError::NotFound("Request not found"))?;

    if row.1 != session.student_id {
        return Err(ApiError::NotFound("Request not found"));
    }
    if row.0 != "PENDING" {
        return Err(ApiError::Conflict("Only pending requests can be withdrawn"));
    }

    sqlx::query(
        "UPDATE app.pc_request
         SET status = 'WITHDRAWN',
             current_step_order = NULL,
             decided_at = now(),
             updated_at = now(),
             row_version = row_version + 1
         WHERE id = $1",
    )
    .bind(request_id)
    .execute(&mut *tx)
    .await?;

    sqlx::query(
        "UPDATE app.pc_request_step
         SET state = 'SKIPPED',
             completed_at = now()
         WHERE request_id = $1 AND state IN ('ACTIVE', 'WAITING')",
    )
    .bind(request_id)
    .execute(&mut *tx)
    .await?;

    audit::log_event(
        &mut tx,
        Some(request_id),
        "STUDENT",
        &session.student_id,
        "REQUEST_WITHDRAWN",
        json!({}),
    )
    .await?;

    tx.commit().await?;

    Ok(HttpResponse::Ok()
        .insert_header(("Cache-Control", "no-store"))
        .json(json!({ "data": { "status": "WITHDRAWN" } })))
}
