use crate::{
    audit, decision, errors::ApiError, normalize,
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

pub fn validate_choice(
    change_type: &str,
    requested_major: Option<&str>,
    requested_minor: Option<&str>,
    current_major: Option<&str>,
    current_minor: Option<&str>,
) -> Result<(Option<String>, Option<String>), ApiError> {
    let req_maj = requested_major.map(|s| s.trim()).filter(|s| !s.is_empty());
    let req_min = requested_minor.map(|s| s.trim()).filter(|s| !s.is_empty());

    match change_type {
        "MAJOR" => {
            let maj = req_maj.ok_or(ApiError::Validation("Requested major is required"))?;
            if req_min.is_some() {
                return Err(ApiError::Validation(
                    "Minor cannot be specified for a major-only change",
                ));
            }
            if let Some(cur) = current_major {
                if !cur.trim().is_empty() && normalize::area_key(maj) == normalize::area_key(cur) {
                    return Err(ApiError::Validation(
                        "Requested major is the same as your current major",
                    ));
                }
            }
            let final_major = maj;
            if let Some(cur_min) = current_minor {
                if !cur_min.trim().is_empty()
                    && normalize::area_key(final_major) == normalize::area_key(cur_min)
                {
                    return Err(ApiError::Validation(
                        "Major and minor cannot be the same program",
                    ));
                }
            }
            Ok((Some(maj.to_string()), None))
        }
        "MINOR" => {
            let min = req_min.ok_or(ApiError::Validation("Requested minor is required"))?;
            if req_maj.is_some() {
                return Err(ApiError::Validation(
                    "Major cannot be specified for a minor-only change",
                ));
            }
            if let Some(cur) = current_minor {
                if !cur.trim().is_empty() && normalize::area_key(min) == normalize::area_key(cur) {
                    return Err(ApiError::Validation(
                        "Requested minor is the same as your current minor",
                    ));
                }
            }
            let final_minor = min;
            if let Some(cur_maj) = current_major {
                if !cur_maj.trim().is_empty()
                    && normalize::area_key(cur_maj) == normalize::area_key(final_minor)
                {
                    return Err(ApiError::Validation(
                        "Major and minor cannot be the same program",
                    ));
                }
            }
            Ok((None, Some(min.to_string())))
        }
        "MAJOR_AND_MINOR" => {
            let maj = req_maj.ok_or(ApiError::Validation("Requested major is required"))?;
            let min = req_min.ok_or(ApiError::Validation("Requested minor is required"))?;
            if let Some(cur) = current_major {
                if !cur.trim().is_empty() && normalize::area_key(maj) == normalize::area_key(cur) {
                    return Err(ApiError::Validation(
                        "Requested major is the same as your current major",
                    ));
                }
            }
            if let Some(cur) = current_minor {
                if !cur.trim().is_empty() && normalize::area_key(min) == normalize::area_key(cur) {
                    return Err(ApiError::Validation(
                        "Requested minor is the same as your current minor",
                    ));
                }
            }
            if normalize::area_key(maj) == normalize::area_key(min) {
                return Err(ApiError::Validation(
                    "Major and minor cannot be the same program",
                ));
            }
            Ok((Some(maj.to_string()), Some(min.to_string())))
        }
        _ => Err(ApiError::Validation("Invalid change type")),
    }
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StepInput {
    pub name: String,
    pub pool_id: Uuid,
    pub rule_type: String,
    pub required_count: Option<i32>,
    pub percent: Option<i32>,
    pub final_authority: bool,
}

pub fn validate_steps(steps: &[StepInput]) -> Result<(), ApiError> {
    if steps.is_empty() || steps.len() > 10 {
        return Err(ApiError::Validation(
            "Policy must have between 1 and 10 steps",
        ));
    }
    for step in steps {
        let name = step.name.trim();
        if name.is_empty() || name.len() > 120 {
            return Err(ApiError::Validation(
                "Step name must be 1–120 characters",
            ));
        }
        let rule = decision::RuleType::parse(&step.rule_type)
            .ok_or(ApiError::Validation("Invalid rule type"))?;
        match rule {
            decision::RuleType::AnyN => {
                let count = step.required_count.unwrap_or(0);
                if count < 1 {
                    return Err(ApiError::Validation(
                        "ANY_N rule requires requiredCount >= 1",
                    ));
                }
                if step.percent.is_some() {
                    return Err(ApiError::Validation("ANY_N rule cannot have percent"));
                }
            }
            decision::RuleType::All => {
                if step.required_count.is_some() || step.percent.is_some() {
                    return Err(ApiError::Validation(
                        "ALL rule cannot have requiredCount or percent",
                    ));
                }
            }
            decision::RuleType::PercentAtLeast | decision::RuleType::PercentMoreThan => {
                let pct = step.percent.unwrap_or(0);
                if !(1..=100).contains(&pct) {
                    return Err(ApiError::Validation(
                        "Percent rules require percent between 1 and 100",
                    ));
                }
                if step.required_count.is_some() {
                    return Err(ApiError::Validation(
                        "Percent rules cannot have requiredCount",
                    ));
                }
            }
        }
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoteResult {
    pub request_status: String,
    pub step_state: String,
}

#[derive(sqlx::FromRow)]
struct CurrentStepRow {
    id: Uuid,
    name: String,
    rule_type: String,
    required_count: i32,
    final_authority: bool,
    member_ids: Vec<i32>,
    state: String,
}

#[derive(sqlx::FromRow)]
struct WaitingStepRow {
    id: Uuid,
    step_order: i32,
}

pub async fn cast_vote(
    pool: &sqlx::PgPool,
    request_id: Uuid,
    voter_user_id: i32,
    decision: &str, // "APPROVE" | "REJECT" (validated by caller)
    comment: Option<String>,
) -> Result<VoteResult, ApiError> {
    let mut tx = pool.begin().await?;

    // 1. Lock request
    let req_row = sqlx::query_as::<_, (String, Option<i32>)>(
        "SELECT status, current_step_order
         FROM app.pc_request
         WHERE id = $1
         FOR UPDATE",
    )
    .bind(request_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(ApiError::NotFound("Request not found"))?;

    let req_status = req_row.0;
    let current_step_order = match req_row.1 {
        Some(order) => order,
        None => {
            return Err(ApiError::Conflict(
                "This request is no longer open for voting",
            ));
        }
    };

    if req_status != "PENDING" {
        return Err(ApiError::Conflict(
            "This request is no longer open for voting",
        ));
    }

    // 2. Lock current step
    let step = sqlx::query_as::<_, CurrentStepRow>(
        "SELECT id, name, rule_type, required_count, final_authority, member_ids, state
         FROM app.pc_request_step
         WHERE request_id = $1 AND step_order = $2
         FOR UPDATE",
    )
    .bind(request_id)
    .bind(current_step_order)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(ApiError::Conflict(
        "Current step not found or not active",
    ))?;

    if step.state != "ACTIVE" {
        return Err(ApiError::Conflict(
            "This request is no longer open for voting",
        ));
    }

    // 3. Voter must be in member_ids
    if !step.member_ids.contains(&voter_user_id) {
        return Err(ApiError::Forbidden(
            "You are not an approver for the current step",
        ));
    }

    // 4. Voter name
    let voter_name: String = sqlx::query_scalar("SELECT username FROM app.users WHERE id = $1")
        .bind(voter_user_id)
        .fetch_optional(&mut *tx)
        .await?
        .unwrap_or_else(|| format!("user {}", voter_user_id));

    // 6. Comment validation
    let trimmed_comment = comment.map(|c| c.trim().to_string()).filter(|c| !c.is_empty());
    if let Some(ref c) = trimmed_comment {
        if c.len() > 2000 {
            return Err(ApiError::Validation(
                "Comment cannot exceed 2000 characters",
            ));
        }
    }
    if decision == "REJECT" && trimmed_comment.is_none() {
        return Err(ApiError::Validation(
            "Please give a reason when rejecting",
        ));
    }

    // 5. Insert vote
    let vote_res = sqlx::query(
        "INSERT INTO app.pc_vote (
            id, request_id, step_id, voter_user_id, voter_name, decision, comment, voted_at
         ) VALUES (
            gen_random_uuid(), $1, $2, $3, $4, $5, $6, now()
         ) ON CONFLICT (step_id, voter_user_id) DO NOTHING",
    )
    .bind(request_id)
    .bind(step.id)
    .bind(voter_user_id)
    .bind(&voter_name)
    .bind(decision)
    .bind(&trimmed_comment)
    .execute(&mut *tx)
    .await?;

    if vote_res.rows_affected() == 0 {
        return Err(ApiError::Conflict(
            "You have already voted on this step",
        ));
    }

    // 7. Audit VOTE_CAST (no comment text)
    audit::log_event(
        &mut tx,
        Some(request_id),
        "STAFF",
        &voter_user_id.to_string(),
        "VOTE_CAST",
        json!({
            "stepOrder": current_step_order,
            "decision": decision
        }),
    )
    .await?;

    // 8. Count votes
    let counts = sqlx::query_as::<_, (i64, i64)>(
        "SELECT count(*) FILTER (WHERE decision = 'APPROVE') AS approvals,
                count(*) FILTER (WHERE decision = 'REJECT')  AS rejections
         FROM app.pc_vote
         WHERE step_id = $1",
    )
    .bind(step.id)
    .fetch_one(&mut *tx)
    .await?;

    let approvals = counts.0 as u32;
    let rejections = counts.1 as u32;
    let pool_size = step.member_ids.len() as u32;

    let mut new_step_state = "ACTIVE".to_string();
    let mut new_request_status = "PENDING".to_string();

    // 9. Evaluation
    if step.final_authority {
        if decision == "APPROVE" {
            new_step_state = "PASSED".to_string();
            new_request_status = "APPROVED".to_string();

            sqlx::query(
                "UPDATE app.pc_request_step
                 SET state = 'PASSED', completed_at = now()
                 WHERE id = $1",
            )
            .bind(step.id)
            .execute(&mut *tx)
            .await?;

            audit::log_event(
                &mut tx,
                Some(request_id),
                "SYSTEM",
                "system",
                "STEP_PASSED",
                json!({ "stepOrder": current_step_order }),
            )
            .await?;

            let waiting_steps = sqlx::query_as::<_, WaitingStepRow>(
                "SELECT id, step_order
                 FROM app.pc_request_step
                 WHERE request_id = $1 AND state = 'WAITING'
                 ORDER BY step_order",
            )
            .bind(request_id)
            .fetch_all(&mut *tx)
            .await?;

            for ws in waiting_steps {
                sqlx::query(
                    "UPDATE app.pc_request_step
                     SET state = 'SKIPPED', completed_at = now()
                     WHERE id = $1",
                )
                .bind(ws.id)
                .execute(&mut *tx)
                .await?;

                audit::log_event(
                    &mut tx,
                    Some(request_id),
                    "SYSTEM",
                    "system",
                    "STEP_SKIPPED",
                    json!({ "stepOrder": ws.step_order }),
                )
                .await?;
            }
        } else {
            new_step_state = "FAILED".to_string();
            new_request_status = "REJECTED".to_string();

            sqlx::query(
                "UPDATE app.pc_request_step
                 SET state = 'FAILED', completed_at = now()
                 WHERE id = $1",
            )
            .bind(step.id)
            .execute(&mut *tx)
            .await?;

            audit::log_event(
                &mut tx,
                Some(request_id),
                "SYSTEM",
                "system",
                "STEP_FAILED",
                json!({ "stepOrder": current_step_order }),
            )
            .await?;

            let waiting_steps = sqlx::query_as::<_, WaitingStepRow>(
                "SELECT id, step_order
                 FROM app.pc_request_step
                 WHERE request_id = $1 AND state = 'WAITING'
                 ORDER BY step_order",
            )
            .bind(request_id)
            .fetch_all(&mut *tx)
            .await?;

            for ws in waiting_steps {
                sqlx::query(
                    "UPDATE app.pc_request_step
                     SET state = 'SKIPPED', completed_at = now()
                     WHERE id = $1",
                )
                .bind(ws.id)
                .execute(&mut *tx)
                .await?;

                audit::log_event(
                    &mut tx,
                    Some(request_id),
                    "SYSTEM",
                    "system",
                    "STEP_SKIPPED",
                    json!({ "stepOrder": ws.step_order }),
                )
                .await?;
            }
        }
    } else {
        let outcome = decision::evaluate_step(
            pool_size,
            step.required_count as u32,
            approvals,
            rejections,
        );

        match outcome {
            decision::StepOutcome::Passed => {
                new_step_state = "PASSED".to_string();

                sqlx::query(
                    "UPDATE app.pc_request_step
                     SET state = 'PASSED', completed_at = now()
                     WHERE id = $1",
                )
                .bind(step.id)
                .execute(&mut *tx)
                .await?;

                audit::log_event(
                    &mut tx,
                    Some(request_id),
                    "SYSTEM",
                    "system",
                    "STEP_PASSED",
                    json!({ "stepOrder": current_step_order }),
                )
                .await?;

                let next_step = sqlx::query_as::<_, WaitingStepRow>(
                    "SELECT id, step_order
                     FROM app.pc_request_step
                     WHERE request_id = $1 AND state = 'WAITING'
                     ORDER BY step_order ASC
                     LIMIT 1",
                )
                .bind(request_id)
                .fetch_optional(&mut *tx)
                .await?;

                if let Some(ns) = next_step {
                    sqlx::query(
                        "UPDATE app.pc_request_step
                         SET state = 'ACTIVE', started_at = now()
                         WHERE id = $1",
                    )
                    .bind(ns.id)
                    .execute(&mut *tx)
                    .await?;

                    sqlx::query(
                        "UPDATE app.pc_request
                         SET current_step_order = $2, row_version = row_version + 1, updated_at = now()
                         WHERE id = $1",
                    )
                    .bind(request_id)
                    .bind(ns.step_order)
                    .execute(&mut *tx)
                    .await?;

                    audit::log_event(
                        &mut tx,
                        Some(request_id),
                        "SYSTEM",
                        "system",
                        "STEP_ACTIVATED",
                        json!({ "stepOrder": ns.step_order }),
                    )
                    .await?;
                } else {
                    new_request_status = "APPROVED".to_string();
                }
            }
            decision::StepOutcome::Failed => {
                new_step_state = "FAILED".to_string();
                new_request_status = "REJECTED".to_string();

                sqlx::query(
                    "UPDATE app.pc_request_step
                     SET state = 'FAILED', completed_at = now()
                     WHERE id = $1",
                )
                .bind(step.id)
                .execute(&mut *tx)
                .await?;

                audit::log_event(
                    &mut tx,
                    Some(request_id),
                    "SYSTEM",
                    "system",
                    "STEP_FAILED",
                    json!({ "stepOrder": current_step_order }),
                )
                .await?;

                let waiting_steps = sqlx::query_as::<_, WaitingStepRow>(
                    "SELECT id, step_order
                     FROM app.pc_request_step
                     WHERE request_id = $1 AND state = 'WAITING'
                     ORDER BY step_order",
                )
                .bind(request_id)
                .fetch_all(&mut *tx)
                .await?;

                for ws in waiting_steps {
                    sqlx::query(
                        "UPDATE app.pc_request_step
                         SET state = 'SKIPPED', completed_at = now()
                         WHERE id = $1",
                    )
                    .bind(ws.id)
                    .execute(&mut *tx)
                    .await?;

                    audit::log_event(
                        &mut tx,
                        Some(request_id),
                        "SYSTEM",
                        "system",
                        "STEP_SKIPPED",
                        json!({ "stepOrder": ws.step_order }),
                    )
                    .await?;
                }
            }
            decision::StepOutcome::Pending => {
                // No state change
            }
        }
    }

    // 10. Update request if APPROVED or REJECTED
    if new_request_status == "APPROVED" || new_request_status == "REJECTED" {
        sqlx::query(
            "UPDATE app.pc_request
             SET status = $2,
                 decided_at = now(),
                 decided_by = $3,
                 decision_note = $4,
                 current_step_order = NULL,
                 row_version = row_version + 1,
                 updated_at = now()
             WHERE id = $1",
        )
        .bind(request_id)
        .bind(&new_request_status)
        .bind(voter_user_id)
        .bind(&trimmed_comment)
        .execute(&mut *tx)
        .await?;

        let event = if new_request_status == "APPROVED" {
            "REQUEST_APPROVED"
        } else {
            "REQUEST_REJECTED"
        };
        audit::log_event(
            &mut tx,
            Some(request_id),
            "STAFF",
            &voter_user_id.to_string(),
            event,
            json!({}),
        )
        .await?;
    } else {
        // Step 11: Just bump row_version and updated_at if not already updated
        sqlx::query(
            "UPDATE app.pc_request
             SET row_version = row_version + 1, updated_at = now()
             WHERE id = $1",
        )
        .bind(request_id)
        .execute(&mut *tx)
        .await?;
    }

    tx.commit().await?;

    Ok(VoteResult {
        request_status: new_request_status,
        step_state: new_step_state,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_invalid_type() {
        let res = validate_choice("INVALID", Some("Math"), None, None, None);
        assert!(matches!(res, Err(ApiError::Validation("Invalid change type"))));
    }

    #[test]
    fn test_major_with_minor_supplied() {
        let res = validate_choice("MAJOR", Some("Math"), Some("Physics"), None, None);
        assert!(matches!(
            res,
            Err(ApiError::Validation("Minor cannot be specified for a major-only change"))
        ));
    }

    #[test]
    fn test_same_as_current() {
        let res = validate_choice("MAJOR", Some("Economics"), None, Some(" economics "), None);
        assert!(matches!(
            res,
            Err(ApiError::Validation("Requested major is the same as your current major"))
        ));

        let res_min = validate_choice("MINOR", None, Some("Design"), None, Some("DESIGN"));
        assert!(matches!(
            res_min,
            Err(ApiError::Validation("Requested minor is the same as your current minor"))
        ));
    }

    #[test]
    fn test_major_equals_final_minor() {
        // requested major equals current minor
        let res = validate_choice("MAJOR", Some("Finance"), None, Some("Economics"), Some("Finance"));
        assert!(matches!(
            res,
            Err(ApiError::Validation("Major and minor cannot be the same program"))
        ));

        // requested minor equals current major
        let res2 = validate_choice("MINOR", None, Some("Finance"), Some("Finance"), Some("Design"));
        assert!(matches!(
            res2,
            Err(ApiError::Validation("Major and minor cannot be the same program"))
        ));

        // both requested and same
        let res3 = validate_choice("MAJOR_AND_MINOR", Some("Finance"), Some("Finance"), None, None);
        assert!(matches!(
            res3,
            Err(ApiError::Validation("Major and minor cannot be the same program"))
        ));
    }

    #[test]
    fn test_happy_path_all_three_types() {
        let (maj, min) = validate_choice("MAJOR", Some("Computer Science"), None, Some("Physics"), Some("Math")).unwrap();
        assert_eq!(maj, Some("Computer Science".to_string()));
        assert_eq!(min, None);

        let (maj2, min2) = validate_choice("MINOR", None, Some("Philosophy"), Some("Physics"), Some("Math")).unwrap();
        assert_eq!(maj2, None);
        assert_eq!(min2, Some("Philosophy".to_string()));

        let (maj3, min3) = validate_choice("MAJOR_AND_MINOR", Some("Computer Science"), Some("Philosophy"), Some("Physics"), Some("Math")).unwrap();
        assert_eq!(maj3, Some("Computer Science".to_string()));
        assert_eq!(min3, Some("Philosophy".to_string()));
    }

    #[test]
    fn test_validate_steps() {
        let valid_step = StepInput {
            name: "Council".to_string(),
            pool_id: Uuid::new_v4(),
            rule_type: "ANY_N".to_string(),
            required_count: Some(2),
            percent: None,
            final_authority: false,
        };
        assert!(validate_steps(&[valid_step.clone()]).is_ok());

        // empty steps
        assert!(validate_steps(&[]).is_err());

        // invalid rule type
        let mut bad_rule = valid_step.clone();
        bad_rule.rule_type = "BAD".to_string();
        assert!(validate_steps(&[bad_rule]).is_err());

        // ALL with count
        let mut all_with_count = valid_step.clone();
        all_with_count.rule_type = "ALL".to_string();
        all_with_count.required_count = Some(1);
        assert!(validate_steps(&[all_with_count]).is_err());

        // PERCENT_AT_LEAST with bad percent
        let mut pct_bad = valid_step.clone();
        pct_bad.rule_type = "PERCENT_AT_LEAST".to_string();
        pct_bad.required_count = None;
        pct_bad.percent = Some(105);
        assert!(validate_steps(&[pct_bad]).is_err());
    }
}
