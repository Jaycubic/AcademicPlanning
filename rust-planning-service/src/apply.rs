// rust-planning-service/src/apply.rs
// Transactional sectioning apply engine with in-place updates, letter reservation, and audit logging.
// This module is only available when the "database" feature is enabled.

#[cfg(feature = "database")]
use serde_json::json;
#[cfg(feature = "database")]
use sqlx::{PgPool, Postgres, Transaction};
#[cfg(feature = "database")]
use std::collections::{HashMap, HashSet};

#[cfg(feature = "database")]
use crate::dto::{
    ApplyMode, ApplyReq, ApplyResp, OfferingPreview, Skipped, Warning,
};
#[cfg(feature = "database")]
use crate::engine::capacity::{self, OfferingScope, PolicyRow};
#[cfg(feature = "database")]
use crate::engine::letters::{self, LetterSource};
#[cfg(feature = "database")]
use crate::engine::section_id::{self, CompiledRule, NumberMode, Rule, SingleSuffix};
#[cfg(feature = "database")]
use crate::engine::sectioning::{plan_sizes, PlanInput, Strategy};
#[cfg(feature = "database")]
use crate::engine::semester;
#[cfg(feature = "database")]
use crate::errors::AppError;

#[cfg(feature = "database")]
#[derive(Debug, sqlx::FromRow)]
#[allow(dead_code)]
struct CycleRow {
    id: i32,
    status: String,
    default_capacity: i32,
    min_tail_ratio: f64,
    sectioning_strategy: String,
    config: serde_json::Value,
}

#[cfg(feature = "database")]
#[derive(Debug, sqlx::FromRow)]
struct PolicyDbRow {
    batch: Option<String>,
    course_code: Option<String>,
    area: Option<String>,
    capacity: Option<i32>,
    balance: Option<String>,
}

#[cfg(feature = "database")]
#[derive(Debug, sqlx::FromRow)]
struct RuleDbRow {
    id: i32,
    priority: i32,
    batch_regex: String,
    unit_regex: String,
    program_prefix: String,
    unit_token: String,
    number_mode: String,
    fixed_number: Option<i32>,
    enabled: bool,
    notes: Option<String>,
}

#[cfg(feature = "database")]
#[derive(Debug, sqlx::FromRow)]
#[allow(dead_code)]
struct OfferingDbRow {
    id: i32,
    cycle_id: i32,
    batch: String,
    semester: String,
    course_code: String,
    course_title: String,
    credits: f64,
    area: Option<String>,
    department: Option<String>,
    school: Option<String>,
    department_id: Option<i32>,
    school_id: Option<i32>,
    demand_count: i32,
    capacity_resolved: Option<i32>,
    source: String,
    status: String,
    flags: serde_json::Value,
    split_plan: Option<serde_json::Value>,
}

#[cfg(feature = "database")]
#[derive(Debug, sqlx::FromRow, Clone)]
#[allow(dead_code)]
struct SectionDbRow {
    id: i32,
    cycle_id: i32,
    offering_id: i32,
    batch: String,
    semester: String,
    course_code: String,
    seq: i32,
    section_id: Option<String>,
    section_letters: Option<String>,
    merged_letters: Option<Vec<String>>,
    is_merged: bool,
    capacity: Option<i32>,
    enrolled: i32,
    source: String,
    locked: bool,
    status: String,
    has_faculty: bool,
}

#[cfg(feature = "database")]
struct UpdateSectionItem {
    id: i32,
    seq: i32,
    section_id: Option<String>,
    section_letters: Option<String>,
    capacity: i32,
    enrolled: i32,
}

#[cfg(feature = "database")]
struct InsertSectionItem {
    cycle_id: i32,
    offering_id: i32,
    batch: String,
    semester: String,
    course_code: String,
    seq: i32,
    section_id: Option<String>,
    section_letters: Option<String>,
    capacity: i32,
    enrolled: i32,
}

#[cfg(feature = "database")]
struct UpdateOfferingItem {
    id: i32,
    capacity_resolved: i32,
    flags_patch: serde_json::Value,
}

#[cfg(feature = "database")]
pub async fn apply_sectioning(pool: &PgPool, req: ApplyReq) -> Result<ApplyResp, AppError> {
    let dry_run = req.dry_run.unwrap_or(false);

    // 1. Load and validate Cycle
    let cycle = sqlx::query_as::<_, CycleRow>(
        r#"
        SELECT id, status, default_capacity, min_tail_ratio::float8 as min_tail_ratio, sectioning_strategy, config
        FROM app.plan_cycle
        WHERE id = $1
        "#
    )
    .bind(req.cycle_id)
    .fetch_optional(pool)
    .await?
    .ok_or_else(|| AppError::NotFound(format!("Plan cycle {} not found", req.cycle_id)))?;

    // Status check
    let allowed_status = ["DEMAND_READY", "SECTIONED"];
    let is_faculty_entry = cycle.status == "FACULTY_ENTRY";
    let has_explicit_offerings = req
        .offering_ids
        .as_ref()
        .map_or(false, |ids| !ids.is_empty());

    if !allowed_status.contains(&cycle.status.as_str()) && !(is_faculty_entry && has_explicit_offerings) {
        return Err(AppError::ConflictWithCode {
            msg: format!(
                "Cannot run sectioning on cycle in state '{}'. Allowed states: DEMAND_READY, SECTIONED",
                cycle.status
            ),
            code: "CYCLE_STATE".to_string(),
        });
    }

    // 2. Parse Cycle Config
    let single_section_suffix = cycle
        .config
        .get("single_section_suffix")
        .and_then(|v| v.as_str())
        .unwrap_or("NONE");
    let suffix_mode = if single_section_suffix.eq_ignore_ascii_case("A") {
        SingleSuffix::A
    } else {
        SingleSuffix::None
    };

    let capacity_mode = cycle
        .config
        .get("section_capacity_mode")
        .and_then(|v| v.as_str())
        .unwrap_or("SIZE");

    let _strategy = match cycle.sectioning_strategy.as_str() {
        "EVEN" | "Even" => Strategy::Even,
        _ => Strategy::FillThenRebalance,
    };

    let min_tail_hundredths = (cycle.min_tail_ratio * 100.0).round().clamp(10.0, 100.0) as u32;

    // 3. Load Policies
    let policy_rows = sqlx::query_as::<_, PolicyDbRow>(
        r#"
        SELECT batch, course_code, area, capacity, balance
        FROM app.plan_course_policy
        WHERE cycle_id = $1
        "#
    )
    .bind(req.cycle_id)
    .fetch_all(pool)
    .await?;

    let policies: Vec<PolicyRow> = policy_rows
        .into_iter()
        .map(|r| {
            let balance = r.balance.as_deref().and_then(|b| match b.to_uppercase().as_str() {
                "EVEN" => Some(Strategy::Even),
                "FILL_THEN_REBALANCE" => Some(Strategy::FillThenRebalance),
                _ => None,
            });
            PolicyRow {
                batch: r.batch,
                course_code: r.course_code,
                area: r.area,
                capacity: r.capacity,
                balance,
            }
        })
        .collect();

    // 4. Load Section ID Rules
    let rule_rows = sqlx::query_as::<_, RuleDbRow>(
        r#"
        SELECT id, priority, batch_regex, unit_regex, program_prefix, unit_token, number_mode, fixed_number, enabled, notes
        FROM app.plan_section_id_rule
        WHERE enabled = true
        ORDER BY priority ASC
        "#
    )
    .fetch_all(pool)
    .await?;

    let rules: Vec<Rule> = rule_rows
        .into_iter()
        .map(|r| {
            let mode = if r.number_mode == "FIXED" {
                NumberMode::Fixed
            } else {
                NumberMode::FromSemester
            };
            Rule {
                id: Some(r.id),
                priority: r.priority,
                batch_regex: r.batch_regex,
                unit_regex: r.unit_regex,
                program_prefix: r.program_prefix,
                unit_token: r.unit_token,
                number_mode: mode,
                fixed_number: r.fixed_number,
                enabled: r.enabled,
                notes: r.notes,
            }
        })
        .collect();

    let compiled_rules = CompiledRule::compile_all(rules);

    // 5. Letter Source
    let letter_source = match sqlx::query_scalar::<_, Option<String>>(
        "SELECT section_alphabet FROM app.section_coding ORDER BY id"
    )
    .fetch_all(pool)
    .await
    {
        Ok(rows) => {
            let letters: Vec<String> = rows
                .into_iter()
                .flatten()
                .map(|s| s.trim().to_uppercase())
                .filter(|s| !s.is_empty())
                .collect();
            let distinct_singles: HashSet<String> = letters
                .iter()
                .filter(|s| s.len() == 1 && s.chars().all(|c| c.is_ascii_uppercase()))
                .cloned()
                .collect();
            if distinct_singles.len() >= 26 {
                LetterSource::Custom(letters)
            } else {
                LetterSource::Generated
            }
        }
        Err(_) => LetterSource::Generated,
    };

    // 6. Load Offerings in scope
    let mut offerings_query = String::from(
        r#"
        SELECT id, cycle_id, batch, semester, course_code, course_title, credits::float8 as credits,
               area, department, school, department_id, school_id, demand_count, capacity_resolved,
               source, status, flags, split_plan
        FROM app.plan_offering
        WHERE cycle_id = $1 AND status = 'ACTIVE'
        "#
    );

    let has_offering_ids = req.offering_ids.as_ref().map_or(false, |ids| !ids.is_empty());
    let has_batches = req.batches.as_ref().map_or(false, |b| !b.is_empty());

    if has_offering_ids {
        offerings_query.push_str(" AND id = ANY($2)");
    } else {
        offerings_query.push_str(" AND source = 'DEMAND' AND demand_count > 0");
    }

    if has_batches {
        let param_idx = if has_offering_ids { 3 } else { 2 };
        offerings_query.push_str(&format!(" AND batch = ANY(${param_idx})"));
    }

    offerings_query.push_str(" ORDER BY batch, semester, course_code, id");

    let mut query = sqlx::query_as::<_, OfferingDbRow>(&offerings_query).bind(req.cycle_id);

    if has_offering_ids {
        query = query.bind(req.offering_ids.as_ref().unwrap());
    }

    if has_batches {
        query = query.bind(req.batches.as_ref().unwrap());
    }

    let offerings = query.fetch_all(pool).await?;

    if offerings.is_empty() {
        return Ok(ApplyResp {
            cycle_id: req.cycle_id,
            dry_run,
            offerings_processed: 0,
            sections_created: 0,
            sections_updated: 0,
            sections_cancelled: 0,
            sections_deleted: 0,
            skipped: vec![],
            warnings: vec![],
            preview: if dry_run { Some(vec![]) } else { None },
        });
    }

    let offering_ids: Vec<i32> = offerings.iter().map(|o| o.id).collect();

    // 7. Load existing sections for offerings
    let existing_sections_raw = sqlx::query_as::<_, SectionDbRow>(
        r#"
        SELECT s.id, s.cycle_id, s.offering_id, s.batch, s.semester, s.course_code, s.seq, s.section_id,
               s.section_letters, s.merged_letters, s.is_merged, s.capacity, s.enrolled, s.source, s.locked, s.status,
               EXISTS(SELECT 1 FROM app.plan_section_faculty f WHERE f.section_pk = s.id) as has_faculty
        FROM app.plan_section s
        WHERE s.offering_id = ANY($1) AND s.status = 'ACTIVE'
        ORDER BY s.offering_id, s.seq ASC
        "#
    )
    .bind(&offering_ids)
    .fetch_all(pool)
    .await?;

    let mut existing_sections_by_offering: HashMap<i32, Vec<SectionDbRow>> = HashMap::new();
    for sec in existing_sections_raw {
        existing_sections_by_offering
            .entry(sec.offering_id)
            .or_default()
            .push(sec);
    }

    // 8. Execute Sectioning Algorithm
    let mut skipped = Vec::new();
    let mut warnings = Vec::new();
    let mut previews = Vec::new();

    let mut sections_to_update: Vec<UpdateSectionItem> = Vec::new();
    let mut sections_to_insert: Vec<InsertSectionItem> = Vec::new();
    let mut sections_to_cancel: Vec<i32> = Vec::new();
    let mut sections_to_delete: Vec<i32> = Vec::new();
    let mut offerings_to_update: Vec<UpdateOfferingItem> = Vec::new();

    let mut offerings_processed: u32 = 0;
    let mut sections_created: u32 = 0;
    let mut sections_updated: u32 = 0;
    let mut sections_cancelled: u32 = 0;
    let mut sections_deleted: u32 = 0;

    for offering in &offerings {
        let existing = existing_sections_by_offering
            .remove(&offering.id)
            .unwrap_or_default();

        // Check FILL_MISSING mode
        if req.mode == ApplyMode::FillMissing && !existing.is_empty() {
            skipped.push(Skipped {
                offering_id: offering.id,
                course_code: offering.course_code.clone(),
                reason: "HAS_SECTIONS".to_string(),
            });
            continue;
        }

        let annexure_cap = offering
            .flags
            .get("annexure_capacity")
            .and_then(|v| v.as_i64())
            .map(|v| v as i32);

        let scope = OfferingScope {
            batch: &offering.batch,
            course_code: &offering.course_code,
            area: offering.area.as_deref(),
        };

        let (cap, cap_src, strategy) =
            capacity::resolve(cycle.default_capacity, &policies, &scope, annexure_cap);

        let parsed = semester::parse(Some(&offering.semester));
        let matched_rule = section_id::resolve_rule(&compiled_rules, &offering.batch, &parsed);

        if matched_rule.is_none() {
            warnings.push(Warning {
                offering_id: offering.id,
                code: "NO_SECTION_ID_RULE".into(),
                message: format!(
                    "No section ID rule matched for batch '{}' semester '{}'",
                    offering.batch, offering.semester
                ),
            });
        }

        if offering.department_id.is_none() || offering.school_id.is_none() {
            warnings.push(Warning {
                offering_id: offering.id,
                code: "OWNER_UNRESOLVED".into(),
                message: format!("Offering {} owner unresolved", offering.course_code),
            });
        }

        if offering
            .flags
            .get("capacity_conflict")
            .and_then(|v| v.as_bool())
            .unwrap_or(false)
            || offering
                .flags
                .get("attribute_mixed")
                .and_then(|v| v.as_bool())
                .unwrap_or(false)
        {
            warnings.push(Warning {
                offering_id: offering.id,
                code: "CAPACITY_CONFLICT".into(),
                message: format!(
                    "Offering {} has capacity conflict or mixed attributes",
                    offering.course_code
                ),
            });
        }

        // Partition preserved vs engine sections
        let (preserved, engine_existing): (Vec<SectionDbRow>, Vec<SectionDbRow>) =
            existing.into_iter().partition(|s| s.locked || s.source == "MANUAL");

        let preserved_enrolled: u32 = preserved
            .iter()
            .map(|s| s.enrolled.max(0) as u32)
            .sum();

        let remaining = (offering.demand_count as u32).saturating_sub(preserved_enrolled);

        let sizes = plan_sizes(&PlanInput {
            enrolled: remaining,
            cap,
            min_tail_hundredths,
            strategy: strategy.unwrap_or_default(),
        })
        .map_err(|e| {
            AppError::Internal(format!(
                "Sectioning error for offering {}: {}",
                offering.id, e
            ))
        })?;

        let total_sections = preserved.len() + sizes.len();

        // Extract used letters from preserved sections
        let mut used_letters = HashSet::new();
        for p in &preserved {
            if let Some(ref l) = p.section_letters {
                for tok in letters::tokenize(l) {
                    used_letters.insert(tok);
                }
            }

            // PRESERVED_BARE_ID check
            if total_sections >= 2 {
                if let (Some(ref sid), Some(r)) = (&p.section_id, matched_rule) {
                    let num = match r.number_mode {
                        NumberMode::Fixed => r.fixed_number.unwrap_or(0),
                        NumberMode::FromSemester => parsed.no.unwrap_or(0) as i32,
                    };
                    let bare_id = format!("{}{}{}", r.program_prefix, r.unit_token, num);
                    if sid == &bare_id {
                        warnings.push(Warning {
                            offering_id: offering.id,
                            code: "PRESERVED_BARE_ID".into(),
                            message: format!(
                                "Preserved section {} retained bare ID '{}' but offering has {} sections",
                                p.id, sid, total_sections
                            ),
                        });
                    }
                }
            }
        }

        let allocated_letters = letters::next_free(&letter_source, &used_letters, sizes.len());

        let mut planned_sids: Vec<Option<String>> = Vec::with_capacity(sizes.len());
        let max_seq = preserved
            .iter()
            .map(|s| s.seq)
            .max()
            .unwrap_or(0)
            .max(engine_existing.len() as i32);

        for (i, &size) in sizes.iter().enumerate() {
            let letters_i = if total_sections == 1 && suffix_mode == SingleSuffix::None {
                None
            } else {
                Some(allocated_letters[i].as_str())
            };

            let sid = section_id::build(matched_rule, &parsed, letters_i, total_sections, suffix_mode);
            planned_sids.push(sid.clone());

            let cap_i = if capacity_mode == "SIZE" {
                size as i32
            } else {
                cap as i32
            };
            let enrolled_i = size as i32;
            let letters_str = letters_i.map(|s| s.to_string());

            if i < engine_existing.len() {
                // Update in place preserving section_pk
                let sec_id = engine_existing[i].id;
                sections_to_update.push(UpdateSectionItem {
                    id: sec_id,
                    seq: (i + 1) as i32,
                    section_id: sid,
                    section_letters: letters_str,
                    capacity: cap_i,
                    enrolled: enrolled_i,
                });
                sections_updated += 1;
            } else {
                // Insert new section
                let seq = max_seq + 1 + (i - engine_existing.len()) as i32;
                sections_to_insert.push(InsertSectionItem {
                    cycle_id: offering.cycle_id,
                    offering_id: offering.id,
                    batch: offering.batch.clone(),
                    semester: offering.semester.clone(),
                    course_code: offering.course_code.clone(),
                    seq,
                    section_id: sid,
                    section_letters: letters_str,
                    capacity: cap_i,
                    enrolled: enrolled_i,
                });
                sections_created += 1;
            }
        }

        // Excess engine sections
        if sizes.len() < engine_existing.len() {
            for extra in &engine_existing[sizes.len()..] {
                if extra.has_faculty {
                    sections_to_cancel.push(extra.id);
                    sections_cancelled += 1;
                } else {
                    sections_to_delete.push(extra.id);
                    sections_deleted += 1;
                }
            }
        }

        // Offering updates
        offerings_to_update.push(UpdateOfferingItem {
            id: offering.id,
            capacity_resolved: cap as i32,
            flags_patch: json!({
                "capacity_source": cap_src.as_str(),
                "needs_resection": false
            }),
        });

        offerings_processed += 1;

        if dry_run {
            previews.push(OfferingPreview {
                offering_id: offering.id,
                batch: offering.batch.clone(),
                semester: offering.semester.clone(),
                course_code: offering.course_code.clone(),
                demand: offering.demand_count,
                capacity: cap,
                capacity_source: cap_src.as_str().to_string(),
                sizes,
                section_ids: planned_sids,
            });
        }
    }

    // 9. Write to database if not dry_run
    if !dry_run {
        let mut tx: Transaction<'_, Postgres> = pool.begin().await?;

        // Updates
        for item in sections_to_update {
            sqlx::query(
                r#"
                UPDATE app.plan_section
                SET seq = $1, section_id = $2, section_letters = $3, capacity = $4, enrolled = $5, updated_at = now()
                WHERE id = $6
                "#
            )
            .bind(item.seq)
            .bind(item.section_id)
            .bind(item.section_letters)
            .bind(item.capacity)
            .bind(item.enrolled)
            .bind(item.id)
            .execute(&mut *tx)
            .await?;
        }

        // Inserts
        for item in sections_to_insert {
            sqlx::query(
                r#"
                INSERT INTO app.plan_section
                  (cycle_id, offering_id, batch, semester, course_code, seq, section_id, section_letters, capacity, enrolled, source, locked, status, created_at, updated_at)
                VALUES
                  ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'ENGINE', false, 'ACTIVE', now(), now())
                "#
            )
            .bind(item.cycle_id)
            .bind(item.offering_id)
            .bind(&item.batch)
            .bind(&item.semester)
            .bind(&item.course_code)
            .bind(item.seq)
            .bind(item.section_id)
            .bind(item.section_letters)
            .bind(item.capacity)
            .bind(item.enrolled)
            .execute(&mut *tx)
            .await?;
        }

        // Cancelled sections
        if !sections_to_cancel.is_empty() {
            sqlx::query(
                "UPDATE app.plan_section SET status = 'CANCELLED', updated_at = now() WHERE id = ANY($1)"
            )
            .bind(&sections_to_cancel)
            .execute(&mut *tx)
            .await?;
        }

        // Deleted sections
        if !sections_to_delete.is_empty() {
            sqlx::query("DELETE FROM app.plan_section WHERE id = ANY($1)")
                .bind(&sections_to_delete)
                .execute(&mut *tx)
                .await?;
        }

        // Offering updates
        for item in offerings_to_update {
            sqlx::query(
                r#"
                UPDATE app.plan_offering
                SET capacity_resolved = $1, flags = flags || $2, updated_at = now()
                WHERE id = $3
                "#
            )
            .bind(item.capacity_resolved)
            .bind(item.flags_patch)
            .bind(item.id)
            .execute(&mut *tx)
            .await?;
        }

        // Audit log entry
        let audit_payload = json!({
            "cycle_id": req.cycle_id,
            "mode": req.mode,
            "offerings_processed": offerings_processed,
            "sections_created": sections_created,
            "sections_updated": sections_updated,
            "sections_cancelled": sections_cancelled,
            "sections_deleted": sections_deleted,
            "skipped_count": skipped.len(),
            "warnings_count": warnings.len(),
        });

        sqlx::query(
            r#"
            INSERT INTO app.plan_audit_log (cycle_id, entity, entity_id, action, after, user_id, created_at)
            VALUES ($1, 'CYCLE', $1::text, 'SECTIONING_APPLY', $2, $3, now())
            "#
        )
        .bind(req.cycle_id)
        .bind(audit_payload)
        .bind(req.user_id)
        .execute(&mut *tx)
        .await?;

        tx.commit().await?;
    }

    Ok(ApplyResp {
        cycle_id: req.cycle_id,
        dry_run,
        offerings_processed,
        sections_created,
        sections_updated,
        sections_cancelled,
        sections_deleted,
        skipped,
        warnings,
        preview: if dry_run { Some(previews) } else { None },
    })
}
