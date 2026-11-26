use actix_web::{web, HttpRequest, HttpResponse, Scope};
use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

use crate::{
    audit, auth, errors::ApiError, routes::staff::fetch_request_detail, state::AppState,
    workflow::{self, StepInput},
};

pub fn scope() -> Scope {
    web::scope("/admin")
        .route("/users", web::get().to(search_users))
        .route("/pools", web::get().to(list_pools))
        .route("/pools", web::post().to(create_pool))
        .route("/pools/{id}", web::put().to(update_pool))
        .route("/policies", web::get().to(list_policies))
        .route("/policies", web::post().to(create_policy))
        .route("/policies/{id}", web::put().to(update_policy))
        .route("/windows", web::get().to(list_windows))
        .route("/windows", web::post().to(create_window))
        .route("/windows/{id}", web::put().to(update_window))
        .route("/requests", web::get().to(list_requests))
        .route("/requests/{id}", web::get().to(get_request))
        .route("/requests/{id}/mark-applied", web::post().to(mark_applied))
}

#[derive(Deserialize)]
struct SearchUsersQuery {
    search: Option<String>,
}

#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct UserSummary {
    pub id: i32,
    pub username: String,
    pub email: String,
    pub department: Option<String>,
}

async fn search_users(
    request: HttpRequest,
    state: web::Data<AppState>,
    query: web::Query<SearchUsersQuery>,
) -> Result<HttpResponse, ApiError> {
    auth::require_admin(&request, &state)?;
    let search = query.search.as_deref().unwrap_or("").trim();

    let users = sqlx::query_as::<_, UserSummary>(
        "SELECT id, username, email, department
         FROM app.users
         WHERE is_active = true
           AND ($1 = '' OR username ILIKE '%' || $1 || '%' OR email ILIKE '%' || $1 || '%')
         ORDER BY username
         LIMIT 25",
    )
    .bind(search)
    .fetch_all(&state.postgres)
    .await?;

    Ok(HttpResponse::Ok()
        .insert_header(("Cache-Control", "no-store"))
        .json(json!({ "data": users })))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PoolMemberDetail {
    pub user_id: i32,
    pub username: String,
    pub email: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PoolDetail {
    pub id: Uuid,
    pub name: String,
    pub description: Option<String>,
    pub is_active: bool,
    pub member_count: usize,
    pub members: Vec<PoolMemberDetail>,
}

#[derive(sqlx::FromRow)]
struct PoolDbRow {
    id: Uuid,
    name: String,
    description: Option<String>,
    is_active: bool,
}

#[derive(sqlx::FromRow)]
struct PoolMemberDbRow {
    pool_id: Uuid,
    user_id: i32,
    username: String,
    email: String,
}

async fn list_pools(
    request: HttpRequest,
    state: web::Data<AppState>,
) -> Result<HttpResponse, ApiError> {
    auth::require_admin(&request, &state)?;

    let pools = sqlx::query_as::<_, PoolDbRow>(
        "SELECT id, name, description, is_active
         FROM app.pc_pool
         ORDER BY name",
    )
    .fetch_all(&state.postgres)
    .await?;

    let members = sqlx::query_as::<_, PoolMemberDbRow>(
        "SELECT pm.pool_id, pm.user_id, u.username, u.email
         FROM app.pc_pool_member pm
         JOIN app.users u ON u.id = pm.user_id
         ORDER BY u.username",
    )
    .fetch_all(&state.postgres)
    .await?;

    let result: Vec<PoolDetail> = pools
        .into_iter()
        .map(|p| {
            let pool_members: Vec<PoolMemberDetail> = members
                .iter()
                .filter(|m| m.pool_id == p.id)
                .map(|m| PoolMemberDetail {
                    user_id: m.user_id,
                    username: m.username.clone(),
                    email: m.email.clone(),
                })
                .collect();
            let member_count = pool_members.len();
            PoolDetail {
                id: p.id,
                name: p.name,
                description: p.description,
                is_active: p.is_active,
                member_count,
                members: pool_members,
            }
        })
        .collect();

    Ok(HttpResponse::Ok()
        .insert_header(("Cache-Control", "no-store"))
        .json(json!({ "data": result })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PoolInput {
    name: String,
    description: Option<String>,
    member_ids: Vec<i32>,
}

async fn create_pool(
    request: HttpRequest,
    state: web::Data<AppState>,
    body: web::Json<PoolInput>,
) -> Result<HttpResponse, ApiError> {
    let claims = auth::require_admin(&request, &state)?;
    let staff_id = auth::staff_user_id(&claims)?;

    let name = body.name.trim();
    if name.is_empty() || name.len() > 120 {
        return Err(ApiError::Validation("Pool name must be 1–120 characters"));
    }

    let mut tx = state.postgres.begin().await?;

    // Check members exist and active
    for uid in &body.member_ids {
        let exists = sqlx::query_scalar::<_, bool>(
            "SELECT EXISTS(SELECT 1 FROM app.users WHERE id = $1 AND is_active = true)",
        )
        .bind(uid)
        .fetch_one(&mut *tx)
        .await?;
        if !exists {
            return Err(ApiError::Validation(
                "One or more approvers not found or inactive",
            ));
        }
    }

    let pool_id = Uuid::new_v4();
    sqlx::query(
        "INSERT INTO app.pc_pool (id, name, description, is_active, created_by)
         VALUES ($1, $2, $3, true, $4)",
    )
    .bind(pool_id)
    .bind(name)
    .bind(&body.description)
    .bind(staff_id)
    .execute(&mut *tx)
    .await?;

    for uid in &body.member_ids {
        sqlx::query(
            "INSERT INTO app.pc_pool_member (pool_id, user_id, added_by)
             VALUES ($1, $2, $3)
             ON CONFLICT DO NOTHING",
        )
        .bind(pool_id)
        .bind(uid)
        .bind(staff_id)
        .execute(&mut *tx)
        .await?;
    }

    audit::log_event(
        &mut tx,
        None,
        "STAFF",
        &staff_id.to_string(),
        "POOL_CHANGED",
        json!({ "poolId": pool_id, "action": "CREATE" }),
    )
    .await?;

    tx.commit().await?;

    Ok(HttpResponse::Created()
        .insert_header(("Cache-Control", "no-store"))
        .json(json!({ "data": { "id": pool_id } })))
}

async fn update_pool(
    request: HttpRequest,
    state: web::Data<AppState>,
    path: web::Path<Uuid>,
    body: web::Json<PoolInput>,
) -> Result<HttpResponse, ApiError> {
    let claims = auth::require_admin(&request, &state)?;
    let staff_id = auth::staff_user_id(&claims)?;
    let pool_id = path.into_inner();

    let name = body.name.trim();
    if name.is_empty() || name.len() > 120 {
        return Err(ApiError::Validation("Pool name must be 1–120 characters"));
    }

    let mut tx = state.postgres.begin().await?;

    let pool_exists = sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS(SELECT 1 FROM app.pc_pool WHERE id = $1)",
    )
    .bind(pool_id)
    .fetch_one(&mut *tx)
    .await?;
    if !pool_exists {
        return Err(ApiError::NotFound("Pool not found"));
    }

    for uid in &body.member_ids {
        let exists = sqlx::query_scalar::<_, bool>(
            "SELECT EXISTS(SELECT 1 FROM app.users WHERE id = $1 AND is_active = true)",
        )
        .bind(uid)
        .fetch_one(&mut *tx)
        .await?;
        if !exists {
            return Err(ApiError::Validation(
                "One or more approvers not found or inactive",
            ));
        }
    }

    sqlx::query(
        "UPDATE app.pc_pool
         SET name = $2, description = $3, updated_at = now()
         WHERE id = $1",
    )
    .bind(pool_id)
    .bind(name)
    .bind(&body.description)
    .execute(&mut *tx)
    .await?;

    sqlx::query("DELETE FROM app.pc_pool_member WHERE pool_id = $1")
        .bind(pool_id)
        .execute(&mut *tx)
        .await?;

    for uid in &body.member_ids {
        sqlx::query(
            "INSERT INTO app.pc_pool_member (pool_id, user_id, added_by)
             VALUES ($1, $2, $3)
             ON CONFLICT DO NOTHING",
        )
        .bind(pool_id)
        .bind(uid)
        .bind(staff_id)
        .execute(&mut *tx)
        .await?;
    }

    audit::log_event(
        &mut tx,
        None,
        "STAFF",
        &staff_id.to_string(),
        "POOL_CHANGED",
        json!({ "poolId": pool_id, "action": "UPDATE" }),
    )
    .await?;

    tx.commit().await?;

    Ok(HttpResponse::Ok()
        .insert_header(("Cache-Control", "no-store"))
        .json(json!({ "data": { "id": pool_id } })))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PolicyStepDetail {
    pub id: Uuid,
    pub step_order: i32,
    pub name: String,
    pub pool_id: Uuid,
    pub pool_name: String,
    pub rule_type: String,
    pub required_count: Option<i32>,
    pub percent: Option<i32>,
    pub final_authority: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PolicyDetail {
    pub id: Uuid,
    pub name: String,
    pub description: Option<String>,
    pub is_active: bool,
    pub steps: Vec<PolicyStepDetail>,
}

#[derive(sqlx::FromRow)]
struct PolicyDbRow {
    id: Uuid,
    name: String,
    description: Option<String>,
    is_active: bool,
}

#[derive(sqlx::FromRow)]
struct PolicyStepFullRow {
    id: Uuid,
    policy_id: Uuid,
    step_order: i32,
    name: String,
    pool_id: Uuid,
    pool_name: String,
    rule_type: String,
    required_count: Option<i32>,
    percent: Option<i32>,
    final_authority: bool,
}

async fn list_policies(
    request: HttpRequest,
    state: web::Data<AppState>,
) -> Result<HttpResponse, ApiError> {
    auth::require_admin(&request, &state)?;

    let policies = sqlx::query_as::<_, PolicyDbRow>(
        "SELECT id, name, description, is_active
         FROM app.pc_policy
         ORDER BY name",
    )
    .fetch_all(&state.postgres)
    .await?;

    let steps = sqlx::query_as::<_, PolicyStepFullRow>(
        "SELECT s.id, s.policy_id, s.step_order, s.name, s.pool_id, p.name AS pool_name,
                s.rule_type, s.required_count, s.percent, s.final_authority
         FROM app.pc_policy_step s
         JOIN app.pc_pool p ON p.id = s.pool_id
         ORDER BY s.policy_id, s.step_order",
    )
    .fetch_all(&state.postgres)
    .await?;

    let result: Vec<PolicyDetail> = policies
        .into_iter()
        .map(|p| {
            let policy_steps: Vec<PolicyStepDetail> = steps
                .iter()
                .filter(|s| s.policy_id == p.id)
                .map(|s| PolicyStepDetail {
                    id: s.id,
                    step_order: s.step_order,
                    name: s.name.clone(),
                    pool_id: s.pool_id,
                    pool_name: s.pool_name.clone(),
                    rule_type: s.rule_type.clone(),
                    required_count: s.required_count,
                    percent: s.percent,
                    final_authority: s.final_authority,
                })
                .collect();
            PolicyDetail {
                id: p.id,
                name: p.name,
                description: p.description,
                is_active: p.is_active,
                steps: policy_steps,
            }
        })
        .collect();

    Ok(HttpResponse::Ok()
        .insert_header(("Cache-Control", "no-store"))
        .json(json!({ "data": result })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PolicyInput {
    name: String,
    description: Option<String>,
    steps: Vec<StepInput>,
}

async fn create_policy(
    request: HttpRequest,
    state: web::Data<AppState>,
    body: web::Json<PolicyInput>,
) -> Result<HttpResponse, ApiError> {
    let claims = auth::require_admin(&request, &state)?;
    let staff_id = auth::staff_user_id(&claims)?;

    let name = body.name.trim();
    if name.is_empty() || name.len() > 120 {
        return Err(ApiError::Validation(
            "Policy name must be 1–120 characters",
        ));
    }

    workflow::validate_steps(&body.steps)?;

    let mut tx = state.postgres.begin().await?;

    // Check pools exist and active
    for step in &body.steps {
        let pool_active = sqlx::query_scalar::<_, bool>(
            "SELECT EXISTS(SELECT 1 FROM app.pc_pool WHERE id = $1 AND is_active = true)",
        )
        .bind(step.pool_id)
        .fetch_one(&mut *tx)
        .await?;
        if !pool_active {
            return Err(ApiError::Validation("Pool not found or inactive"));
        }
    }

    let policy_id = Uuid::new_v4();
    sqlx::query(
        "INSERT INTO app.pc_policy (id, name, description, is_active, created_by)
         VALUES ($1, $2, $3, true, $4)",
    )
    .bind(policy_id)
    .bind(name)
    .bind(&body.description)
    .bind(staff_id)
    .execute(&mut *tx)
    .await?;

    for (idx, step) in body.steps.iter().enumerate() {
        let step_order = (idx + 1) as i32;
        sqlx::query(
            "INSERT INTO app.pc_policy_step (
                id, policy_id, step_order, name, pool_id, rule_type,
                required_count, percent, final_authority
             ) VALUES (
                gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8
             )",
        )
        .bind(policy_id)
        .bind(step_order)
        .bind(step.name.trim())
        .bind(step.pool_id)
        .bind(&step.rule_type)
        .bind(step.required_count)
        .bind(step.percent)
        .bind(step.final_authority)
        .execute(&mut *tx)
        .await?;
    }

    audit::log_event(
        &mut tx,
        None,
        "STAFF",
        &staff_id.to_string(),
        "POLICY_CHANGED",
        json!({ "policyId": policy_id, "action": "CREATE" }),
    )
    .await?;

    tx.commit().await?;

    Ok(HttpResponse::Created()
        .insert_header(("Cache-Control", "no-store"))
        .json(json!({ "data": { "id": policy_id } })))
}

async fn update_policy(
    request: HttpRequest,
    state: web::Data<AppState>,
    path: web::Path<Uuid>,
    body: web::Json<PolicyInput>,
) -> Result<HttpResponse, ApiError> {
    let claims = auth::require_admin(&request, &state)?;
    let staff_id = auth::staff_user_id(&claims)?;
    let policy_id = path.into_inner();

    let name = body.name.trim();
    if name.is_empty() || name.len() > 120 {
        return Err(ApiError::Validation(
            "Policy name must be 1–120 characters",
        ));
    }

    workflow::validate_steps(&body.steps)?;

    let mut tx = state.postgres.begin().await?;

    let policy_exists = sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS(SELECT 1 FROM app.pc_policy WHERE id = $1)",
    )
    .bind(policy_id)
    .fetch_one(&mut *tx)
    .await?;
    if !policy_exists {
        return Err(ApiError::NotFound("Policy not found"));
    }

    for step in &body.steps {
        let pool_active = sqlx::query_scalar::<_, bool>(
            "SELECT EXISTS(SELECT 1 FROM app.pc_pool WHERE id = $1 AND is_active = true)",
        )
        .bind(step.pool_id)
        .fetch_one(&mut *tx)
        .await?;
        if !pool_active {
            return Err(ApiError::Validation("Pool not found or inactive"));
        }
    }

    sqlx::query(
        "UPDATE app.pc_policy
         SET name = $2, description = $3, row_version = row_version + 1, updated_at = now()
         WHERE id = $1",
    )
    .bind(policy_id)
    .bind(name)
    .bind(&body.description)
    .execute(&mut *tx)
    .await?;

    sqlx::query("DELETE FROM app.pc_policy_step WHERE policy_id = $1")
        .bind(policy_id)
        .execute(&mut *tx)
        .await?;

    for (idx, step) in body.steps.iter().enumerate() {
        let step_order = (idx + 1) as i32;
        sqlx::query(
            "INSERT INTO app.pc_policy_step (
                id, policy_id, step_order, name, pool_id, rule_type,
                required_count, percent, final_authority
             ) VALUES (
                gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8
             )",
        )
        .bind(policy_id)
        .bind(step_order)
        .bind(step.name.trim())
        .bind(step.pool_id)
        .bind(&step.rule_type)
        .bind(step.required_count)
        .bind(step.percent)
        .bind(step.final_authority)
        .execute(&mut *tx)
        .await?;
    }

    audit::log_event(
        &mut tx,
        None,
        "STAFF",
        &staff_id.to_string(),
        "POLICY_CHANGED",
        json!({ "policyId": policy_id, "action": "UPDATE" }),
    )
    .await?;

    tx.commit().await?;

    Ok(HttpResponse::Ok()
        .insert_header(("Cache-Control", "no-store"))
        .json(json!({ "data": { "id": policy_id } })))
}

#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct WindowAdminDetail {
    pub id: Uuid,
    pub title: String,
    pub academic_year: String,
    pub opens_at: chrono::DateTime<chrono::Utc>,
    pub closes_at: chrono::DateTime<chrono::Utc>,
    pub policy_id: Uuid,
    pub policy_name: String,
    pub status: String,
}

async fn list_windows(
    request: HttpRequest,
    state: web::Data<AppState>,
) -> Result<HttpResponse, ApiError> {
    auth::require_admin(&request, &state)?;

    let windows = sqlx::query_as::<_, WindowAdminDetail>(
        "SELECT w.id, w.title, w.academic_year, w.opens_at, w.closes_at, w.policy_id,
                p.name AS policy_name, w.status
         FROM app.pc_window w
         JOIN app.pc_policy p ON p.id = w.policy_id
         ORDER BY w.opens_at DESC",
    )
    .fetch_all(&state.postgres)
    .await?;

    Ok(HttpResponse::Ok()
        .insert_header(("Cache-Control", "no-store"))
        .json(json!({ "data": windows })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CreateWindowInput {
    title: String,
    academic_year: String,
    opens_at: chrono::DateTime<chrono::Utc>,
    closes_at: chrono::DateTime<chrono::Utc>,
    policy_id: Uuid,
}

async fn create_window(
    request: HttpRequest,
    state: web::Data<AppState>,
    body: web::Json<CreateWindowInput>,
) -> Result<HttpResponse, ApiError> {
    let claims = auth::require_admin(&request, &state)?;
    let staff_id = auth::staff_user_id(&claims)?;

    let title = body.title.trim();
    if title.is_empty() {
        return Err(ApiError::Validation("Title cannot be empty"));
    }
    if body.closes_at <= body.opens_at {
        return Err(ApiError::Validation("Closes at must be after opens at"));
    }
    let acad_year = body.academic_year.trim();
    if !acad_year.chars().all(|c| c.is_ascii_digit() || c == '-') || acad_year.len() != 7 {
        return Err(ApiError::Validation(
            "Academic year must be in format YYYY-YY",
        ));
    }

    let policy_exists = sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS(SELECT 1 FROM app.pc_policy WHERE id = $1)",
    )
    .bind(body.policy_id)
    .fetch_one(&state.postgres)
    .await?;
    if !policy_exists {
        return Err(ApiError::Validation("Policy not found"));
    }

    let mut tx = state.postgres.begin().await?;

    let window_id = Uuid::new_v4();
    sqlx::query(
        "INSERT INTO app.pc_window (
            id, title, academic_year, opens_at, closes_at, policy_id, status, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6, 'DRAFT', $7)",
    )
    .bind(window_id)
    .bind(title)
    .bind(acad_year)
    .bind(body.opens_at)
    .bind(body.closes_at)
    .bind(body.policy_id)
    .bind(staff_id)
    .execute(&mut *tx)
    .await?;

    audit::log_event(
        &mut tx,
        None,
        "STAFF",
        &staff_id.to_string(),
        "WINDOW_CHANGED",
        json!({ "windowId": window_id, "action": "CREATE" }),
    )
    .await?;

    tx.commit().await?;

    Ok(HttpResponse::Created()
        .insert_header(("Cache-Control", "no-store"))
        .json(json!({ "data": { "id": window_id } })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct UpdateWindowInput {
    title: String,
    academic_year: String,
    opens_at: chrono::DateTime<chrono::Utc>,
    closes_at: chrono::DateTime<chrono::Utc>,
    policy_id: Uuid,
    status: String,
}

async fn update_window(
    request: HttpRequest,
    state: web::Data<AppState>,
    path: web::Path<Uuid>,
    body: web::Json<UpdateWindowInput>,
) -> Result<HttpResponse, ApiError> {
    let claims = auth::require_admin(&request, &state)?;
    let staff_id = auth::staff_user_id(&claims)?;
    let window_id = path.into_inner();

    let title = body.title.trim();
    if title.is_empty() {
        return Err(ApiError::Validation("Title cannot be empty"));
    }
    if body.closes_at <= body.opens_at {
        return Err(ApiError::Validation("Closes at must be after opens at"));
    }
    let acad_year = body.academic_year.trim();
    if !acad_year.chars().all(|c| c.is_ascii_digit() || c == '-') || acad_year.len() != 7 {
        return Err(ApiError::Validation(
            "Academic year must be in format YYYY-YY",
        ));
    }
    if !matches!(body.status.as_str(), "DRAFT" | "OPEN" | "CLOSED") {
        return Err(ApiError::Validation("Invalid window status"));
    }

    let mut tx = state.postgres.begin().await?;

    if body.status == "OPEN" {
        // Policy must be active
        let policy_active = sqlx::query_scalar::<_, bool>(
            "SELECT is_active FROM app.pc_policy WHERE id = $1",
        )
        .bind(body.policy_id)
        .fetch_optional(&mut *tx)
        .await?
        .unwrap_or(false);

        if !policy_active {
            return Err(ApiError::Conflict(
                "Cannot open window: referenced policy is not active",
            ));
        }

        // Every step's pool must have >= 1 active member
        let empty_pool_count: i64 = sqlx::query_scalar(
            "SELECT count(*)
             FROM app.pc_policy_step s
             WHERE s.policy_id = $1
               AND NOT EXISTS (
                 SELECT 1
                 FROM app.pc_pool_member m
                 JOIN app.users u ON u.id = m.user_id
                 WHERE m.pool_id = s.pool_id AND u.is_active = true
               )",
        )
        .bind(body.policy_id)
        .fetch_one(&mut *tx)
        .await?;

        if empty_pool_count > 0 {
            return Err(ApiError::Conflict(
                "Cannot open window: a policy step has no active approvers",
            ));
        }
    }

    sqlx::query(
        "UPDATE app.pc_window
         SET title = $2, academic_year = $3, opens_at = $4, closes_at = $5,
             policy_id = $6, status = $7, updated_at = now()
         WHERE id = $1",
    )
    .bind(window_id)
    .bind(title)
    .bind(acad_year)
    .bind(body.opens_at)
    .bind(body.closes_at)
    .bind(body.policy_id)
    .bind(&body.status)
    .execute(&mut *tx)
    .await?;

    audit::log_event(
        &mut tx,
        None,
        "STAFF",
        &staff_id.to_string(),
        "WINDOW_CHANGED",
        json!({ "windowId": window_id, "action": "UPDATE", "status": body.status }),
    )
    .await?;

    tx.commit().await?;

    Ok(HttpResponse::Ok()
        .insert_header(("Cache-Control", "no-store"))
        .json(json!({ "data": { "id": window_id } })))
}

#[derive(Deserialize)]
struct ListRequestsQuery {
    status: Option<String>,
    q: Option<String>,
    limit: Option<i64>,
}

#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct AdminRequestItem {
    pub id: Uuid,
    pub request_no: String,
    pub student_id: String,
    pub student_name: Option<String>,
    pub batch: String,
    pub change_type: String,
    pub requested_major: Option<String>,
    pub requested_minor: Option<String>,
    pub status: String,
    pub submitted_at: chrono::DateTime<chrono::Utc>,
    pub decided_at: Option<chrono::DateTime<chrono::Utc>>,
    pub applied_at: Option<chrono::DateTime<chrono::Utc>>,
}

async fn list_requests(
    request: HttpRequest,
    state: web::Data<AppState>,
    query: web::Query<ListRequestsQuery>,
) -> Result<HttpResponse, ApiError> {
    auth::require_admin(&request, &state)?;

    let status_filter = query.status.as_deref().unwrap_or("").trim();
    let q_filter = query.q.as_deref().unwrap_or("").trim();
    let limit = query.limit.unwrap_or(50).clamp(1, 200);

    let requests = sqlx::query_as::<_, AdminRequestItem>(
        "SELECT id, request_no, student_id, student_name, batch, change_type,
                requested_major, requested_minor, status, submitted_at, decided_at, applied_at
         FROM app.pc_request
         WHERE ($1 = '' OR status = $1)
           AND ($2 = '' OR student_id ILIKE '%' || $2 || '%' OR student_name ILIKE '%' || $2 || '%' OR request_no ILIKE '%' || $2 || '%')
         ORDER BY submitted_at DESC
         LIMIT $3",
    )
    .bind(status_filter)
    .bind(q_filter)
    .bind(limit)
    .fetch_all(&state.postgres)
    .await?;

    Ok(HttpResponse::Ok()
        .insert_header(("Cache-Control", "no-store"))
        .json(json!({ "data": requests })))
}

async fn get_request(
    request: HttpRequest,
    state: web::Data<AppState>,
    path: web::Path<Uuid>,
) -> Result<HttpResponse, ApiError> {
    let claims = auth::require_admin(&request, &state)?;
    let user_id = auth::staff_user_id(&claims)?;
    let request_id = path.into_inner();

    let detail = fetch_request_detail(&state.postgres, request_id, user_id, true).await?;

    Ok(HttpResponse::Ok()
        .insert_header(("Cache-Control", "no-store"))
        .json(json!({ "data": detail })))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct MarkAppliedBody {
    note: Option<String>,
}

async fn mark_applied(
    request: HttpRequest,
    state: web::Data<AppState>,
    path: web::Path<Uuid>,
    body: web::Json<MarkAppliedBody>,
) -> Result<HttpResponse, ApiError> {
    let claims = auth::require_admin(&request, &state)?;
    let staff_id = auth::staff_user_id(&claims)?;
    let request_id = path.into_inner();

    let mut tx = state.postgres.begin().await?;

    let status = sqlx::query_scalar::<_, String>(
        "SELECT status FROM app.pc_request WHERE id = $1 FOR UPDATE",
    )
    .bind(request_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(ApiError::NotFound("Request not found"))?;

    if status != "APPROVED" {
        return Err(ApiError::Conflict(
            "Request must be in APPROVED status to mark as applied",
        ));
    }

    sqlx::query(
        "UPDATE app.pc_request
         SET status = 'APPLIED',
             applied_at = now(),
             applied_by = $2,
             applied_note = $3,
             row_version = row_version + 1,
             updated_at = now()
         WHERE id = $1",
    )
    .bind(request_id)
    .bind(staff_id)
    .bind(&body.note)
    .execute(&mut *tx)
    .await?;

    audit::log_event(
        &mut tx,
        Some(request_id),
        "STAFF",
        &staff_id.to_string(),
        "REQUEST_APPLIED",
        json!({}),
    )
    .await?;

    tx.commit().await?;

    Ok(HttpResponse::Ok()
        .insert_header(("Cache-Control", "no-store"))
        .json(json!({ "data": { "status": "APPLIED" } })))
}
