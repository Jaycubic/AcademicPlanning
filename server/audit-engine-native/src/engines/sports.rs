// src/engines/sports.rs
//
// Rust port of sportsAuditingController.js → triggerSportsAudit (inner loops).
//
// Two distinct audit modes selected by `year_context` in params:
//
//  "year1"    — Fail-only scan.  Students are still completing Year-1 sports.
//               Only active Fails (no clearing Pass anywhere) are flagged.
//               Pass "[]" for all_students_json; audits must include my_term.
//
//  "standard" — Cumulative pass-count check (Year 2+).
//               Flag any student who has fewer than `required_passes` passes
//               across all sports terms.
//               Pass the full all_students JSON for this context.
//
// Node.js is responsible for:
//   • All Sequelize queries (audits, allStudents)
//   • Determining year_context, max_my_term, is_year1_completed
//   • Upserting the returned flagged records
//   • AuditManager lock / progress updates

use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

// ── Input record types ────────────────────────────────────────────────────────

/// A sports-filtered DegreeProgressAudit row.
/// `my_term` is only meaningful for the year1 path; it may be absent
/// for the standard path (Node.js omits it from attributes).
#[derive(Deserialize, Clone)]
pub struct SportsRecord {
    pub student_id: String,
    pub student_name: Option<String>,
    /// "Pass", "Fail", or null (enrolled / in-progress)
    pub grade_result: Option<String>,
    /// Letter grade, e.g. "F", "A"
    pub grade: Option<String>,
    pub course_code: Option<String>,
    /// May be integer or string — only used in year1 path
    pub my_term: Option<serde_json::Value>,
}

/// Minimal student row from the allStudents Sequelize query (standard path).
#[derive(Deserialize)]
pub struct StudentRow {
    pub student_id: String,
    pub student_name: Option<String>,
}

/// Params JSON from Node.js controller.
#[derive(Deserialize)]
#[allow(dead_code)] // `normalized_year` is part of the JSON contract; used by JS for DB writes
struct SportsParams {
    year_context: String,
    /// Year-1 path: 1 = first half of year, 2 = second half
    #[serde(default)]
    max_my_term: u32,
    normalized_year: Option<String>,
    /// Standard path: whether year 1 has fully completed
    #[serde(default)]
    is_year1_completed: bool,
    /// Standard path: how many passes required (4 for PGB/PGD, 2 for MSC)
    #[serde(default = "default_required_passes")]
    required_passes: u32,
}

fn default_required_passes() -> u32 {
    4
}

/// Flagged student returned to Node.js for upsert.
#[derive(Serialize)]
pub struct FlaggedSports {
    pub student_id: String,
    pub student_name: String,
    pub shortfall_details: String,
    pub count_passed: u32,
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/// Extract integer term value from the JSON my_term field (number or string).
fn term_val(v: &Option<serde_json::Value>) -> u32 {
    match v {
        Some(serde_json::Value::Number(n)) => n.as_f64().unwrap_or(0.0) as u32,
        Some(serde_json::Value::String(s)) => {
            let digits: String = s.chars().filter(|c| c.is_ascii_digit()).collect();
            digits.parse::<u32>().unwrap_or(0)
        }
        _ => 0,
    }
}

/// Mirror JS `cleanStr`: strip `#` characters and trim whitespace.
fn clean_str(s: &str) -> String {
    s.replace('#', "").trim().to_string()
}

// ── Year-1 fail-only scan ─────────────────────────────────────────────────────

/// Per-course grade accumulator for the year-1 path.
struct CourseGrades {
    /// All grade_result values seen for this course across all terms
    all_grades: HashSet<Option<String>>,
    /// grade_result values seen only for terms <= max_my_term
    grades_in_range: HashSet<Option<String>>,
    /// Letter grade to display when failing (e.g. "F")
    letter_grade: String,
}

/// Per-student accumulator for the year-1 path.
struct Year1Student {
    name: String,
    courses: HashMap<String, CourseGrades>,
    max_term_in_records: u32,
}

fn run_year1(records: &[SportsRecord], max_my_term: u32) -> Vec<FlaggedSports> {
    // ── Build per-student, per-course grade sets ──────────────────────────────
    let mut student_map: HashMap<String, Year1Student> = HashMap::with_capacity(256);

    for rec in records {
        let tv = term_val(&rec.my_term);
        let entry = student_map
            .entry(rec.student_id.clone())
            .or_insert_with(|| Year1Student {
                name: rec.student_name.clone().unwrap_or_default(),
                courses: HashMap::new(),
                max_term_in_records: 0,
            });

        if tv > entry.max_term_in_records {
            entry.max_term_in_records = tv;
        }

        let code = rec
            .course_code
            .as_deref()
            .map(clean_str)
            .unwrap_or_default();
        if code.is_empty() {
            continue;
        }

        let cg = entry.courses.entry(code).or_insert_with(|| CourseGrades {
            all_grades: HashSet::new(),
            grades_in_range: HashSet::new(),
            letter_grade: String::new(),
        });

        cg.all_grades.insert(rec.grade_result.clone());

        if tv <= max_my_term {
            cg.grades_in_range.insert(rec.grade_result.clone());
        }

        if rec.grade_result.as_deref() == Some("Fail") {
            cg.letter_grade = rec
                .grade
                .clone()
                .unwrap_or_else(|| "F".to_string());
        }
    }

    // ── Evaluate per student in parallel ─────────────────────────────────────
    let entries: Vec<(String, Year1Student)> = student_map.into_iter().collect();

    entries
        .into_par_iter()
        .filter_map(|(student_id, data)| {
            // A student is a "repeater" if they have records beyond 2× the
            // expected term window (same heuristic as the JS controller).
            let is_repeater = data.max_term_in_records > max_my_term * 2;

            let mut failed_courses: Vec<String> = Vec::new();

            for (code, cg) in &data.courses {
                let grades_to_consider = if is_repeater {
                    &cg.all_grades
                } else {
                    &cg.grades_in_range
                };

                // `null` in JS becomes None in Rust.  Either Pass or null
                // (enrolled/in-progress) clears the fail flag.
                let has_pass = cg.all_grades.contains(&Some("Pass".to_string()))
                    || cg.all_grades.contains(&None);
                let has_fail_in_range =
                    grades_to_consider.contains(&Some("Fail".to_string()));

                if has_fail_in_range && !has_pass {
                    let letter = if cg.letter_grade.is_empty() {
                        "F".to_string()
                    } else {
                        cg.letter_grade.clone()
                    };
                    failed_courses.push(format!("{code} ({letter})"));
                }
            }

            if failed_courses.is_empty() {
                return None;
            }

            Some(FlaggedSports {
                student_id,
                student_name: data.name,
                shortfall_details: format!("Failed: {}", failed_courses.join(", ")),
                count_passed: 0,
            })
        })
        .collect()
}

// ── Standard (Year 2+) cumulative pass-count check ───────────────────────────

struct StandardStudent {
    student_name: String,
    passed_count: u32,
}

fn run_standard(
    audits: &[SportsRecord],
    all_students: &[StudentRow],
    is_year1_completed: bool,
    required_passes: u32,
) -> Vec<FlaggedSports> {
    // Seed map from the all_students roster (every active student starts at 0)
    let mut student_map: HashMap<String, StandardStudent> =
        all_students
            .iter()
            .map(|s| {
                (
                    s.student_id.clone(),
                    StandardStudent {
                        student_name: s.student_name.clone().unwrap_or_default(),
                        passed_count: 0,
                    },
                )
            })
            .collect();

    // Accumulate passes (and in-progress credits when year 1 is not yet done)
    for rec in audits {
        let entry = match student_map.get_mut(&rec.student_id) {
            Some(e) => e,
            None => continue, // Withdrawn / Inactive student not in roster
        };

        let grade = rec.grade_result.as_deref().unwrap_or("");
        let is_pass = grade.trim().eq_ignore_ascii_case("pass");
        // In-progress = null grade AND year-1 not yet completed
        let is_in_progress = rec.grade_result.is_none() && !is_year1_completed;

        if is_pass || is_in_progress {
            entry.passed_count += 1;
        }
    }

    // Evaluate per student in parallel
    let entries: Vec<(String, StandardStudent)> = student_map.into_iter().collect();

    entries
        .into_par_iter()
        .filter_map(|(student_id, data)| {
            if data.passed_count < required_passes {
                Some(FlaggedSports {
                    student_id,
                    student_name: data.student_name,
                    shortfall_details: format!(
                        "Shortfall: {}/{} Sports Completed",
                        data.passed_count, required_passes
                    ),
                    count_passed: data.passed_count,
                })
            } else {
                None
            }
        })
        .collect()
}

// ── Public entry point ────────────────────────────────────────────────────────

pub fn run(
    audits_json: &str,
    all_students_json: &str,
    params_json: &str,
) -> Result<String, Box<dyn std::error::Error + Send + Sync>> {
    let params: SportsParams = serde_json::from_str(params_json)?;
    let audits: Vec<SportsRecord> = serde_json::from_str(audits_json)?;

    let flagged = match params.year_context.as_str() {
        "year1" => run_year1(&audits, params.max_my_term),
        "standard" => {
            let all_students: Vec<StudentRow> = serde_json::from_str(all_students_json)?;
            run_standard(
                &audits,
                &all_students,
                params.is_year1_completed,
                params.required_passes,
            )
        }
        other => {
            return Err(format!("Unknown year_context: '{other}'").into());
        }
    };

    Ok(serde_json::to_string(&flagged)?)
}
