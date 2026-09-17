// src/engines/foundation_core.rs
//
// Rust port of foundationCoreAuditingController.js → triggerFoundationCoreAudit
// (inner computation loop, lines 225-366 of the original JS).
//
// Node.js is responsible for:
//   • Sequelize findAll for all batch records
//   • findMandatoryCourses(batch, year1Acad, 1) → m1_courses
//   • findMandatoryCourses(batch, year2Acad, 2) → m2_courses
//   • periodToMyTerm(period) → target_my_term
//   • Upserting the returned flagged records
//   • AuditManager lock / progress
//
// This module does the pure CPU work:
//   1.  Group records by student, build maxMyTerm and record list
//   2.  Determine period label (user-selected or chain-based)
//   3.  Run checkRequirements for m1 (≥ term 1) and m2 (≥ term 4)
//   4.  Scan Foundation Core pe_group records for explicit uncleared fails
//   5.  Return flagged students (deduped missing + failed lists)

use super::common::{build_chain, get_record_period, term_val};
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

// ── Input types ───────────────────────────────────────────────────────────────

#[derive(Deserialize, Clone)]
pub struct FcRecord {
    pub student_id: String,
    pub student_name: Option<String>,
    pub course_code: Option<String>,
    pub course_offering_id: Option<String>,
    pub grade_result: Option<String>,
    pub grade: Option<String>,
    pub my_term: Option<serde_json::Value>,
    pub pe_group_name: Option<String>,
}

#[derive(Deserialize)]
#[allow(dead_code)]
struct FcParams {
    m1_courses: Vec<String>,
    m2_courses: Vec<String>,
    /// Result of periodToMyTerm(period) from JS; 999 means "no period → use full history"
    target_my_term: u32,
    /// User-selected period label (e.g. "Sem-3") as passed by the frontend.
    /// Empty string means Rust should auto-detect from the chain.
    user_period: String,
    batch: String,
    /// When true (Specific audit mode), skip the global Foundation Core fail
    /// scan (STEP 2) and only check the mandatory curriculum courses.
    #[serde(default)]
    specific_mode: bool,
}

// ── Output ────────────────────────────────────────────────────────────────────

#[derive(Serialize)]
pub struct FcFlagged {
    pub student_id: String,
    pub student_name: String,
    pub period: String,
    pub missing_courses: Vec<String>,
    pub failed_courses: Vec<String>,
}

// ── Per-student accumulator ───────────────────────────────────────────────────

struct StudentData {
    student_name: String,
    records: Vec<FcRecord>,
    max_my_term: u32,
}

// ── checkRequirements (mirrors JS function of the same name) ──────────────────

/// Returns (missing_codes, failed_codes) for a mandatory course list.
/// Only flags a course as "failed" if there is an explicit Fail record AND no Pass.
/// In-progress / null grades are ignored (not flagged).
fn check_requirements(mandatory: &[String], records: &[FcRecord]) -> (Vec<String>, Vec<String>) {
    let mut missing: Vec<String> = Vec::new();
    let mut failed: Vec<String> = Vec::new();

    for code in mandatory {
        let attempts: Vec<&FcRecord> = records
            .iter()
            .filter(|r| r.course_code.as_deref() == Some(code.as_str()))
            .collect();

        if attempts.is_empty() {
            missing.push(code.clone());
            continue;
        }

        let has_passed = attempts.iter().any(|r| {
            r.grade_result
                .as_deref()
                .map(|g| g.trim().eq_ignore_ascii_case("pass"))
                .unwrap_or(false)
        });

        if !has_passed {
            if let Some(fail_rec) = attempts.iter().find(|r| {
                r.grade_result
                    .as_deref()
                    .map(|g| g.trim().eq_ignore_ascii_case("fail"))
                    .unwrap_or(false)
            }) {
                let letter = fail_rec.grade.clone().unwrap_or_else(|| "F".to_string());
                failed.push(format!("{} ({})", code, letter));
            }
            // null / in-progress → NOT flagged
        }
    }

    (missing, failed)
}

// ── Public entry point ────────────────────────────────────────────────────────

pub fn run(
    records_json: &str,
    params_json: &str,
) -> Result<String, Box<dyn std::error::Error + Send + Sync>> {
    let records: Vec<FcRecord> = serde_json::from_str(records_json)?;
    let params: FcParams = serde_json::from_str(params_json)?;

    // ── Step 1: Group records by student, find maxMyTerm ─────────────────────
    let mut student_map: HashMap<String, StudentData> = HashMap::with_capacity(512);

    for r in &records {
        let tv = term_val(&r.my_term);
        let entry = student_map
            .entry(r.student_id.clone())
            .or_insert_with(|| StudentData {
                student_name: r.student_name.clone().unwrap_or_default(),
                records: Vec::new(),
                max_my_term: 0,
            });
        entry.records.push(r.clone());
        if tv > entry.max_my_term {
            entry.max_my_term = tv;
        }
    }

    // ── Step 2-4: Process students in parallel ────────────────────────────────
    let student_entries: Vec<(String, StudentData)> = student_map.into_iter().collect();

    let flagged: Vec<FcFlagged> = student_entries
        .into_par_iter()
        .filter_map(|(student_id, data)| {
            let max_my_term = data.max_my_term;

            // Determine period label
            let period = if !params.user_period.is_empty() {
                params.user_period.clone()
            } else {
                let chain = build_chain(max_my_term);
                chain
                    .iter()
                    .find(|&target| {
                        data.records.iter().any(|r| {
                            get_record_period(r.course_offering_id.as_deref()).as_deref()
                                == Some(target.as_str())
                        })
                    })
                    .cloned()
                    .unwrap_or_else(|| format!("Term-{}", max_my_term))
            };

            // Audit up to min(student's current term, user-selected target)
            let check_upto = max_my_term.min(params.target_my_term);

            let mut all_missing: Vec<String> = Vec::new();
            let mut all_failed: Vec<String> = Vec::new();

            // STEP 1: Mandatory curriculum check
            if check_upto >= 1 && !params.m1_courses.is_empty() {
                let (m, f) = check_requirements(&params.m1_courses, &data.records);
                all_missing.extend(m);
                all_failed.extend(f);
            }
            if check_upto >= 4 && !params.m2_courses.is_empty() {
                let (m, f) = check_requirements(&params.m2_courses, &data.records);
                all_missing.extend(m);
                all_failed.extend(f);
            }

            // STEP 2: Global Foundation Core fail check (only explicit Fail, no Pass)
            // In specific mode, skip this — we only audit Annexure-derived courses
            if !params.specific_mode {
            let mut course_status: HashMap<&str, (bool, bool, String)> = HashMap::new(); // code → (passed, failed, grade)

            for r in &data.records {
                let is_fc = r
                    .pe_group_name
                    .as_deref()
                    .map(|g| g.trim().eq_ignore_ascii_case("foundation core"))
                    .unwrap_or(false);
                if !is_fc {
                    continue;
                }
                let code = r.course_code.as_deref().unwrap_or("");
                if code.is_empty() {
                    continue;
                }
                let gr = r.grade_result.as_deref().unwrap_or("").trim();
                let entry = course_status.entry(code).or_insert((false, false, String::new()));
                if gr.eq_ignore_ascii_case("pass") {
                    entry.0 = true;
                } else if gr.eq_ignore_ascii_case("fail") {
                    entry.1 = true;
                    if entry.2.is_empty() {
                        entry.2 = r.grade.clone().unwrap_or_else(|| "F".to_string());
                    }
                }
            }

            for (code, (passed, fc_failed, grade)) in &course_status {
                if *fc_failed && !passed {
                    all_failed.push(format!("{} ({})", code, grade));
                }
            }
            } // end if !params.specific_mode

            // Dedup
            let unique_missing: Vec<String> = {
                let mut seen = std::collections::HashSet::new();
                all_missing.into_iter().filter(|c| seen.insert(c.clone())).collect()
            };
            let unique_failed: Vec<String> = {
                let mut seen = std::collections::HashSet::new();
                all_failed.into_iter().filter(|c| seen.insert(c.clone())).collect()
            };

            if unique_missing.is_empty() && unique_failed.is_empty() {
                return None;
            }

            Some(FcFlagged {
                student_id,
                student_name: data.student_name,
                period,
                missing_courses: unique_missing,
                failed_courses: unique_failed,
            })
        })
        .collect();

    Ok(serde_json::to_string(&flagged)?)
}
