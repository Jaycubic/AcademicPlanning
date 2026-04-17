// src/engines/experiential_learning.rs
//
// Rust port of experientialLearningAuditingController.js → triggerExperientialLearningAudit
// (inner computation loop, building studentHistories + for loop lines 192-295).
//
// Node.js is responsible for:
//   • Sequelize queries: auditRecords, students, studentProgress
//   • isYearCompletedLocal() and allMandatory accumulation loop
//   • progressMap building
//   • Upserting returned flagged records
//   • AuditManager lock / progress
//
// This module does the pure CPU work:
//   1.  Build student histories (passes, enrolled, attempted sets)
//   2.  Logic A: Check mandatory course thresholds vs maxMyTerm
//   3.  Logic B: Flag any attempted EL course that is neither passed nor enrolled
//   4.  Return flagged students with missing/failed program lists

use super::common::build_chain;
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

// ── Input types ───────────────────────────────────────────────────────────────

/// One record from auditRecords (filtered to Experiential Learning Programs).
#[derive(Deserialize)]
pub struct ElAuditRecord {
    pub student_id: String,
    #[allow(dead_code)]
    pub student_name: Option<String>,
    pub course_code: Option<String>,
    pub grade_result: Option<serde_json::Value>, // may be null or string
}

/// One row from the all-students roster query.
#[derive(Deserialize)]
pub struct ElStudent {
    pub student_id: String,
    pub student_name: Option<String>,
}

/// { code: "DAPG101", level: 1 }
#[derive(Deserialize, Clone)]
pub struct MandatoryEntry {
    pub code: String,
    pub level: u32,
}

#[derive(Deserialize)]
#[allow(dead_code)]
struct ElParams {
    is_ug: bool,
    all_mandatory: Vec<MandatoryEntry>,
    /// { "1": "DAPG101", "2": "DIPG203", "3": "INTS285" }
    ug_programs: HashMap<String, String>,
    normalized_year: String,
    batch: String,
    batch_type: String, // "UG" or "PG"
}

// ── Progress map (studentId → maxTerm) ───────────────────────────────────────

type ProgressMap = HashMap<String, u32>;

// ── Output ────────────────────────────────────────────────────────────────────

#[derive(Serialize)]
pub struct ElFlagged {
    pub student_id: String,
    pub student_name: String,
    pub year_level: u32,
    pub batch_type: String,
    pub missing_programs: Vec<String>,
    pub failed_programs: Vec<String>,
}

// ── Grade helpers ─────────────────────────────────────────────────────────────

fn is_pass(grade_result: &serde_json::Value) -> bool {
    if let serde_json::Value::String(s) = grade_result {
        s.trim().eq_ignore_ascii_case("pass")
    } else {
        false
    }
}

fn is_in_progress(grade_result: &serde_json::Value) -> bool {
    matches!(grade_result, serde_json::Value::Null)
        || matches!(grade_result, serde_json::Value::String(s) if s.is_empty())
}

// ── Per-student history ───────────────────────────────────────────────────────

struct StudentHistory {
    name: String,
    passes: HashSet<String>,
    enrolled: HashSet<String>,
    attempted: HashSet<String>,
}

// ── Public entry point ────────────────────────────────────────────────────────

pub fn run(
    audit_records_json: &str,
    students_json: &str,
    progress_map_json: &str,
    params_json: &str,
) -> Result<String, Box<dyn std::error::Error + Send + Sync>> {
    let audit_records: Vec<ElAuditRecord> = serde_json::from_str(audit_records_json)?;
    let students: Vec<ElStudent> = serde_json::from_str(students_json)?;
    let progress_map: ProgressMap = serde_json::from_str(progress_map_json)?;
    let params: ElParams = serde_json::from_str(params_json)?;

    // ── Step 1: Seed student histories from roster ────────────────────────────
    let mut student_histories: HashMap<String, StudentHistory> = students
        .into_iter()
        .map(|s| {
            (
                s.student_id.clone(),
                StudentHistory {
                    name: s.student_name.unwrap_or_default(),
                    passes: HashSet::new(),
                    enrolled: HashSet::new(),
                    attempted: HashSet::new(),
                },
            )
        })
        .collect();

    // ── Step 2: Populate histories from audit records ─────────────────────────
    for r in &audit_records {
        if let Some(hist) = student_histories.get_mut(&r.student_id) {
            let code = match r.course_code.as_deref() {
                Some(c) if !c.is_empty() => c.to_string(),
                _ => continue,
            };
            let grade = r.grade_result.as_ref().unwrap_or(&serde_json::Value::Null);
            hist.attempted.insert(code.clone());
            if is_pass(grade) {
                hist.passes.insert(code);
            } else if is_in_progress(grade) {
                hist.enrolled.insert(code);
            }
        }
    }

    // ── Step 3: Evaluate per student in parallel ──────────────────────────────
    let history_entries: Vec<(String, StudentHistory)> = student_histories.into_iter().collect();

    let flagged: Vec<ElFlagged> = history_entries
        .into_par_iter()
        .filter_map(|(student_id, history)| {
            let max_my_term = progress_map.get(&student_id).copied().unwrap_or(0);
            let _chain = build_chain(max_my_term); // used for context; not needed here directly

            // Logic A: Mandatory course thresholds
            let student_mandatory: Vec<&MandatoryEntry> = if params.is_ug {
                // UG thresholds: 3 → Year1, 6 → Year2, 9 → Year3
                let level_thresholds = [(3u32, 1u32), (6, 2), (9, 3)];
                level_thresholds
                    .iter()
                    .filter(|(threshold, level)| {
                        max_my_term >= *threshold
                            && params.ug_programs.contains_key(&level.to_string())
                    })
                    .filter_map(|(_, level)| {
                        params.all_mandatory
                            .iter()
                            .find(|e| e.level == *level)
                    })
                    .collect()
            } else {
                // PG: all computed-mandatory entries apply
                params.all_mandatory.iter().collect()
            };

            let mut missing: Vec<String> = Vec::new();
            let mut failed: Vec<String> = Vec::new();

            for entry in &student_mandatory {
                if entry.code.is_empty() {
                    continue;
                }
                if !history.passes.contains(&entry.code) {
                    if history.enrolled.contains(&entry.code) {
                        failed.push(entry.code.clone()); // enrolled but not passed
                    } else {
                        missing.push(entry.code.clone());
                    }
                }
            }

            // Logic B: Any attempted EL course not passed or enrolled
            for attempted_code in &history.attempted {
                if !history.passes.contains(attempted_code)
                    && !history.enrolled.contains(attempted_code)
                {
                    failed.push(attempted_code.clone());
                }
            }

            // Dedup both lists
            let unique_missing: Vec<String> = {
                let mut seen = HashSet::new();
                missing.into_iter().filter(|c| seen.insert(c.clone())).collect()
            };
            let unique_failed: Vec<String> = {
                let mut seen = HashSet::new();
                failed.into_iter().filter(|c| seen.insert(c.clone())).collect()
            };

            if unique_missing.is_empty() && unique_failed.is_empty() {
                return None;
            }

            Some(ElFlagged {
                student_id,
                student_name: history.name,
                year_level: max_my_term,
                batch_type: params.batch_type.clone(),
                missing_programs: unique_missing,
                failed_programs: unique_failed,
            })
        })
        .collect();

    Ok(serde_json::to_string(&flagged)?)
}
