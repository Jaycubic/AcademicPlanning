use actix_web::{web, HttpRequest, HttpResponse, Scope};
use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

use crate::{
    auth,
    domain::{Proposal, Snapshot},
    errors::ApiError,
    state::AppState,
    workflow,
};

pub fn scope() -> Scope {
    web::scope("/staff")
        .route("/inbox", web::get().to(inbox))
        .route("/requests/{id}", web::get().to(get_request))
        .route("/requests/{id}/vote", web::post().to(vote))
}

#[derive(Deserialize)]
struct InboxQuery {
    scope: Option<String>,
}

#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct InboxItem {
    pub id: Uuid,
    pub request_no: String,
    pub student_id: String,
    pub student_name: Option<String>,
    pub batch: String,
    pub change_type: String,
    pub current_major: Option<String>,
    pub current_minor: Option<String>,
    pub requested_major: Option<String>,
    pub requested_minor: Option<String>,
    pub status: String,
    pub submitted_at: chrono::DateTime<chrono::Utc>,
    pub step_order: i32,
    pub step_name: String,
}

async fn inbox(
    request: HttpRequest,
    state: web::Data<AppState>,
    query: web::Query<InboxQuery>,
) -> Result<HttpResponse, ApiError> {
    let claims = auth::require_staff(&request, &state)?;
    let user_id = auth::staff_user_id(&claims)?;

    let scope_mode = query.scope.as_deref().unwrap_or("mine");

    let items = if scope_mode == "voted" {
        sqlx::query_as::<_, InboxItem>(
            "SELECT r.id, r.request_no, r.student_id, r.student_name, r.batch, r.change_type,
                    r.current_major, r.current_minor, r.requested_major, r.requested_minor,
                    r.status, r.submitted_at,
                    COALESCE(s.step_order, 1) AS step_order,
                    COALESCE(s.name, '') AS step_name
             FROM app.pc_request r
             LEFT JOIN app.pc_request_step s ON s.request_id = r.id AND s.step_order = COALESCE(r.current_step_order, 1)
             WHERE EXISTS (SELECT 1 FROM app.pc_vote v WHERE v.request_id = r.id AND v.voter_user_id = $1)
             ORDER BY r.submitted_at DESC
             LIMIT 100",
        )
        .bind(user_id)
        .fetch_all(&state.postgres)
        .await?
    } else {
        sqlx::query_as::<_, InboxItem>(
            "SELECT r.id, r.request_no, r.student_id, r.student_name, r.batch, r.change_type,
                    r.current_major, r.current_minor, r.requested_major, r.requested_minor,
                    r.status, r.submitted_at, s.step_order, s.name AS step_name
             FROM app.pc_request r
             JOIN app.pc_request_step s ON s.request_id = r.id AND s.step_order = r.current_step_order
             WHERE r.status = 'PENDING'
               AND s.state = 'ACTIVE'
               AND $1 = ANY(s.member_ids)
               AND NOT EXISTS (SELECT 1 FROM app.pc_vote v WHERE v.step_id = s.id AND v.voter_user_id = $1)
             ORDER BY r.submitted_at",
        )
        .bind(user_id)
        .fetch_all(&state.postgres)
        .await?
    };

    Ok(HttpResponse::Ok()
        .insert_header(("Cache-Control", "no-store"))
        .json(json!({ "data": items })))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoteDetail {
    pub voter_user_id: i32,
    pub voter_name: String,
    pub decision: String,
    pub comment: Option<String>,
    pub voted_at: chrono::DateTime<chrono::Utc>,
}

#[derive(sqlx::FromRow)]
struct VoteDbRow {
    voter_user_id: i32,
    voter_name: String,
    decision: String,
    comment: Option<String>,
    voted_at: chrono::DateTime<chrono::Utc>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StepStaffSummary {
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
struct StepStaffDbRow {
    id: Uuid,
    step_order: i32,
    name: String,
    pool_name: String,
    rule_type: String,
    percent: Option<i32>,
    required_count: i32,
    final_authority: bool,
    state: String,
    member_ids: Vec<i32>,
    pool_size: Option<i32>,
    approvals: Option<i64>,
    rejections: Option<i64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RequestDetailStaff {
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
    pub steps: Vec<StepStaffSummary>,
    pub votes: Vec<VoteDetail>,
    pub can_vote: bool,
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

pub(crate) async fn fetch_request_detail(
    pool: &sqlx::PgPool,
    request_id: Uuid,
    user_id: i32,
    is_admin: bool,
) -> Result<RequestDetailStaff, ApiError> {
    let req_row = sqlx::query_as::<_, RequestDbRow>(
        "SELECT id, request_no, window_id, student_id, student_name, student_email,
                batch, current_year, change_type, current_major, current_secondary_major,
                current_minor, requested_major, requested_minor, reason, snapshot, proposal,
                status, current_step_order, submitted_at, decided_at, decided_by, decision_note,
                applied_at, applied_by, applied_note
         FROM app.pc_request
         WHERE id = $1",
    )
    .bind(request_id)
    .fetch_optional(pool)
    .await?
    .ok_or(ApiError::NotFound("Request not found"))?;

    let step_rows = sqlx::query_as::<_, StepStaffDbRow>(
        "SELECT s.id, s.step_order, s.name, s.pool_name, s.rule_type, s.percent, s.required_count,
                s.final_authority, s.state, s.member_ids, cardinality(s.member_ids) AS pool_size,
                COALESCE((SELECT count(*) FILTER (WHERE decision='APPROVE') FROM app.pc_vote v WHERE v.step_id = s.id), 0) AS approvals,
                COALESCE((SELECT count(*) FILTER (WHERE decision='REJECT') FROM app.pc_vote v WHERE v.step_id = s.id), 0) AS rejections
         FROM app.pc_request_step s
         WHERE s.request_id = $1
         ORDER BY s.step_order",
    )
    .bind(request_id)
    .fetch_all(pool)
    .await?;

    let user_is_member_of_any_step = step_rows.iter().any(|s| s.member_ids.contains(&user_id));
    if !is_admin && !user_is_member_of_any_step {
        return Err(ApiError::Forbidden("Staff authorization required"));
    }

    let vote_rows = sqlx::query_as::<_, VoteDbRow>(
        "SELECT voter_user_id, voter_name, decision, comment, voted_at
         FROM app.pc_vote
         WHERE request_id = $1
         ORDER BY voted_at ASC",
    )
    .bind(request_id)
    .fetch_all(pool)
    .await?;

    let can_vote = if req_row.status == "PENDING" {
        if let Some(active_step_order) = req_row.current_step_order {
            if let Some(active_step) = step_rows.iter().find(|s| s.step_order == active_step_order && s.state == "ACTIVE") {
                let is_member = active_step.member_ids.contains(&user_id);
                let already_voted = vote_rows.iter().any(|v| v.voter_user_id == user_id);
                is_member && !already_voted
            } else {
                false
            }
        } else {
            false
        }
    } else {
        false
    };

    let steps = step_rows
        .into_iter()
        .map(|s| StepStaffSummary {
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

    let votes = vote_rows
        .into_iter()
        .map(|v| VoteDetail {
            voter_user_id: v.voter_user_id,
            voter_name: v.voter_name,
            decision: v.decision,
            comment: v.comment,
            voted_at: v.voted_at,
        })
        .collect();

    let snapshot: Snapshot =
        serde_json::from_value(req_row.snapshot).map_err(|_| ApiError::Internal)?;
    let proposal: Proposal =
        serde_json::from_value(req_row.proposal).map_err(|_| ApiError::Internal)?;

    Ok(RequestDetailStaff {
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
        votes,
        can_vote,
    })
}

async fn get_request(
    request: HttpRequest,
    state: web::Data<AppState>,
    path: web::Path<Uuid>,
) -> Result<HttpResponse, ApiError> {
    let claims = auth::require_staff(&request, &state)?;
    let user_id = auth::staff_user_id(&claims)?;
    let is_admin = claims.role == "admin";
    let request_id = path.into_inner();

    let detail = fetch_request_detail(&state.postgres, request_id, user_id, is_admin).await?;

    Ok(HttpResponse::Ok()
        .insert_header(("Cache-Control", "no-store"))
        .json(json!({ "data": detail })))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct VoteBody {
    decision: String,
    comment: Option<String>,
}

async fn vote(
    request: HttpRequest,
    state: web::Data<AppState>,
    path: web::Path<Uuid>,
    body: web::Json<VoteBody>,
) -> Result<HttpResponse, ApiError> {
    let claims = auth::require_staff(&request, &state)?;
    let user_id = auth::staff_user_id(&claims)?;
    let request_id = path.into_inner();

    if body.decision != "APPROVE" && body.decision != "REJECT" {
        return Err(ApiError::Validation("Invalid decision"));
    }

    let result = workflow::cast_vote(
        &state.postgres,
        request_id,
        user_id,
        &body.decision,
        body.comment.clone(),
    )
    .await?;

    Ok(HttpResponse::Ok()
        .insert_header(("Cache-Control", "no-store"))
        .json(json!({ "data": result })))
}
