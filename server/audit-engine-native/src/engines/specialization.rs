// src/engines/specialization.rs
//
// Rust port of specializationAuditingController.js → triggerSpecializationAudit
// (inner student audit loop within the semester → per-student for loop).
//
// Node.js calls this function ONCE PER SEMESTER, inside the existing outer for
// loop.  Each call receives the pre-accumulated mandate snapshot for that
// semester plus all static lookup tables.  This keeps the mandate DB fetches
// entirely in Node.js while Rust handles the CPU-heavy per-student evaluation.
//
// Node.js is responsible for:
//   • All Sequelize queries (allStudentRecords, studyAbroad, prereqCache,
//     Annexure, NegativePrerequisite, MandatoryCoursesCache)
//   • Accumulating mandates across semesters (Set growth)
//   • Building the flattened lookup maps (majorNegFlat, corePrereqMap, …)
//   • Upserting the returned shortfall entries
//   • AuditManager lock and progress updates
//
// This module does:
//   1.  Build grade-hierarchy student map from raw records (Pass > Enrolled > Fail)
//   2.  For each student in parallel:
//       a.  Major mandatory course check with neg-prereq and study-abroad bypass
//       b.  Major core prereq (MjCo) check
//       c.  Minor mandatory course check with neg-prereq and study-abroad bypass
//       d.  Minor core prereq (MnCo) check
//   3.  Return { major_shortfalls, minor_shortfalls }

use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

use super::common::neg_scope_matches;

// ── Grade representation ──────────────────────────────────────────────────────
// Hierarchy: Pass (3) > Enrolled/null (2) > Failed (1) > Missing/undefined (0)

#[derive(Debug, Clone, PartialEq, Eq)]
enum Grade {
    Missing,
    Failed(String), // best-seen letter grade
    Enrolled,       // null or ""
    Pass,
}

fn grade_rank(g: &Grade) -> u8 {
    match g {
        Grade::Missing => 0,
        Grade::Failed(_) => 1,
        Grade::Enrolled => 2,
        Grade::Pass => 3,
    }
}

/// A grade "satisfies" a requirement if Pass or still Enrolled (in-progress).
fn is_satisfied(g: &Grade) -> bool {
    matches!(g, Grade::Pass | Grade::Enrolled)
}

fn parse_grade_result(grade_result: &Option<String>) -> Grade {
    match grade_result.as_deref() {
        None | Some("") => Grade::Enrolled,
        Some(s) if s.trim().eq_ignore_ascii_case("pass") => Grade::Pass,
        Some(s) => Grade::Failed(s.to_string()),
    }
}

// ── Input types ───────────────────────────────────────────────────────────────

/// One row from DegreeProgressAudit (raw Sequelize output).
#[derive(Deserialize, Clone)]
pub struct SpecRecord {
    pub student_id: String,
    pub student_name: Option<String>,
    pub major: Option<String>,
    pub minor: Option<String>,
    pub course_code: Option<String>,
    pub grade_result: Option<String>,
    pub grade: Option<String>,
}

#[derive(Deserialize)]
struct MajorNegRule {
    minor: Option<String>,
    replacements: Vec<String>,
}

#[derive(Deserialize)]
struct MinorNegRule {
    major: Option<String>,
    replacements: Vec<String>,
}

#[derive(Deserialize)]
#[allow(dead_code)]
struct SpecParams {
    /// { studentId: [cleared_course_codes] }
    study_abroad_map: HashMap<String, Vec<String>>,
    /// { major: { courseCode: [{ minor, replacements }] } }
    major_neg_map: HashMap<String, HashMap<String, Vec<MajorNegRule>>>,
    /// { minor: { courseCode: [{ major, replacements }] } }
    minor_neg_map: HashMap<String, HashMap<String, Vec<MinorNegRule>>>,
    /// { "spec|cat": [MjCo or MnCo prereq codes only] }  — pre-filtered by JS
    core_prereq_map: HashMap<String, Vec<String>>,
    /// Accumulated mandate snapshot for this semester: { "spec|cat": [course_codes] }
    mandate_map: HashMap<String, Vec<String>>,
    /// The current semester label (e.g. "Sem 3") — stored on each returned shortfall
    current_sem: String,
}

// ── Output types ──────────────────────────────────────────────────────────────

#[derive(Serialize)]
pub struct SpecResult {
    pub major_shortfalls: Vec<MajorShortfall>,
    pub minor_shortfalls: Vec<MinorShortfall>,
}

#[derive(Serialize, Debug)]
pub struct MajorShortfall {
    pub student_id: String,
    pub student_name: String,
    pub major: String,
    pub semester: String,
    pub missing_courses: Vec<String>,
    pub failed_courses: Vec<String>,
}

#[derive(Serialize, Debug)]
pub struct MinorShortfall {
    pub student_id: String,
    pub student_name: String,
    pub minor: String,
    pub semester: String,
    pub missing_courses: Vec<String>,
    pub failed_courses: Vec<String>,
}

// ── Per-student compiled state ────────────────────────────────────────────────

struct StudentData {
    student_name: String,
    major: String,
    minor: String,
    courses: HashMap<String, Grade>,
    course_letters: HashMap<String, String>,
}

// ── String cleaning helpers (mirrors JS cleanStr) ─────────────────────────────

fn clean_course_code(s: &str) -> String {
    s.trim_end_matches('#').trim().to_string()
}

/// Strip "Undeclared Major/Minor" artefacts and normalise whitespace.
fn clean_spec_field(s: &str) -> String {
    let cleaned = s
        .replace("Undeclared Major", "")
        .replace("Undeclared Minor", "");
    cleaned.split_whitespace().collect::<Vec<_>>().join(" ")
}

// ── Build grade-hierarchy student map ────────────────────────────────────────

fn build_student_map(records: &[SpecRecord]) -> HashMap<String, StudentData> {
    let mut map: HashMap<String, StudentData> = HashMap::with_capacity(512);

    for r in records {
        let code = r
            .course_code
            .as_deref()
            .map(clean_course_code)
            .unwrap_or_default();
        if code.is_empty() {
            continue;
        }

        let new_grade = parse_grade_result(&r.grade_result);

        let entry = map
            .entry(r.student_id.clone())
            .or_insert_with(|| StudentData {
                student_name: r.student_name.clone().unwrap_or_default(),
                major: clean_spec_field(r.major.as_deref().unwrap_or("")),
                minor: clean_spec_field(r.minor.as_deref().unwrap_or("")),
                courses: HashMap::new(),
                course_letters: HashMap::new(),
            });

        let should_update = entry
            .courses
            .get(&code)
            .map(|cur| grade_rank(&new_grade) > grade_rank(cur))
            .unwrap_or(true);

        if should_update {
            if let Some(letter) = &r.grade {
                if !letter.is_empty() {
                    entry.course_letters.insert(code.clone(), letter.clone());
                }
            }
            entry.courses.insert(code, new_grade);
        }
    }

    map
}

// ── Major shortfall check for one student ────────────────────────────────────

fn check_major(
    student_id: &str,
    data: &StudentData,
    params: &SpecParams,
) -> Option<MajorShortfall> {
    if data.major.is_empty() {
        return None;
    }

    let major_key = format!("{}|Major", data.major);
    let requirements = params
        .mandate_map
        .get(&major_key)
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let has_core_prereqs = params.core_prereq_map.contains_key(&major_key);

    if requirements.is_empty() && !has_core_prereqs {
        return None;
    }

    let mut missing: Vec<String> = Vec::new();
    let mut failed: Vec<String> = Vec::new();

    // ── Mandatory course requirements ──────────────────────────────────────────
    'req_major: for req_code in requirements {
        let grade = data
            .courses
            .get(req_code.as_str())
            .unwrap_or(&Grade::Missing);

        if is_satisfied(grade) {
            continue;
        }

        // Study Abroad bypass
        if let Some(sa_courses) = params.study_abroad_map.get(student_id) {
            let uc = req_code.trim().to_uppercase();
            if sa_courses
                .iter()
                .any(|c| c.trim().to_uppercase() == uc)
            {
                continue 'req_major;
            }
        }

        // Negative prerequisite replacement check — strictly scoped: a rule that also names a minor applies
        // only to students holding that minor; a major-only rule applies to every student of the major.
        if let Some(rules) = params
            .major_neg_map
            .get(data.major.as_str())
            .and_then(|m| m.get(req_code.as_str()))
        {
            if rules.iter()
                .filter(|r| neg_scope_matches(r.minor.as_deref(), &data.minor))
                .flat_map(|r| &r.replacements)
                .any(|rep| {
                    is_satisfied(
                        data.courses
                            .get(rep.as_str())
                            .unwrap_or(&Grade::Missing),
                    )
                })
            {
                continue 'req_major;
            }
        }

        // Flag
        if matches!(grade, Grade::Missing) {
            missing.push(req_code.clone());
        } else {
            let letter = data
                .course_letters
                .get(req_code.as_str())
                .cloned()
                .unwrap_or_else(|| "F".to_string());
            failed.push(format!("{} ({})", req_code, letter));
        }
    }

    // ── Core prerequisite (MjCo) check ────────────────────────────────────────
    if let Some(core_prereqs) = params.core_prereq_map.get(&major_key) {
        for p in core_prereqs {
            let status = data.courses.get(p.as_str()).unwrap_or(&Grade::Missing);
            if !is_satisfied(status) {
                let letter = data
                    .course_letters
                    .get(p.as_str())
                    .cloned()
                    .unwrap_or_else(|| "F".to_string());
                let is_fail = matches!(status, Grade::Failed(_));
                let label = if is_fail {
                    format!("(Missing Core: {} ({}))", p, letter)
                } else {
                    format!("(Missing Core: {})", p)
                };
                if is_fail {
                    failed.push(label);
                } else {
                    missing.push(label);
                }
            }
        }
    }

    if missing.is_empty() && failed.is_empty() {
        return None;
    }

    Some(MajorShortfall {
        student_id: student_id.to_string(),
        student_name: data.student_name.clone(),
        major: data.major.clone(),
        semester: params.current_sem.clone(),
        missing_courses: missing,
        failed_courses: failed,
    })
}

// ── Minor shortfall check for one student ────────────────────────────────────

fn check_minor(
    student_id: &str,
    data: &StudentData,
    params: &SpecParams,
) -> Option<MinorShortfall> {
    if data.minor.is_empty() {
        return None;
    }

    let minor_key = format!("{}|Minor", data.minor);
    let requirements = params
        .mandate_map
        .get(&minor_key)
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let has_core_prereqs = params.core_prereq_map.contains_key(&minor_key);

    if requirements.is_empty() && !has_core_prereqs {
        return None;
    }

    let mut missing: Vec<String> = Vec::new();
    let mut failed: Vec<String> = Vec::new();

    'req_minor: for req_code in requirements {
        let grade = data
            .courses
            .get(req_code.as_str())
            .unwrap_or(&Grade::Missing);

        if is_satisfied(grade) {
            continue;
        }

        // Study Abroad bypass
        if let Some(sa_courses) = params.study_abroad_map.get(student_id) {
            let uc = req_code.trim().to_uppercase();
            if sa_courses
                .iter()
                .any(|c| c.trim().to_uppercase() == uc)
            {
                continue 'req_minor;
            }
        }

        // Negative prerequisite replacement check — strictly scoped: a rule that also names a major applies
        // only to students holding that major; a minor-only rule applies to every student of the minor.
        if let Some(rules) = params
            .minor_neg_map
            .get(data.minor.as_str())
            .and_then(|m| m.get(req_code.as_str()))
        {
            if rules.iter()
                .filter(|r| neg_scope_matches(r.major.as_deref(), &data.major))
                .flat_map(|r| &r.replacements)
                .any(|rep| {
                    is_satisfied(
                        data.courses
                            .get(rep.as_str())
                            .unwrap_or(&Grade::Missing),
                    )
                })
            {
                continue 'req_minor;
            }
        }

        // Flag
        if matches!(grade, Grade::Missing) {
            missing.push(req_code.clone());
        } else {
            let letter = data
                .course_letters
                .get(req_code.as_str())
                .cloned()
                .unwrap_or_else(|| "F".to_string());
            failed.push(format!("{} ({})", req_code, letter));
        }
    }

    // ── Core prerequisite (MnCo) check ────────────────────────────────────────
    if let Some(core_prereqs) = params.core_prereq_map.get(&minor_key) {
        for p in core_prereqs {
            let status = data.courses.get(p.as_str()).unwrap_or(&Grade::Missing);
            if !is_satisfied(status) {
                let letter = data
                    .course_letters
                    .get(p.as_str())
                    .cloned()
                    .unwrap_or_else(|| "F".to_string());
                let is_fail = matches!(status, Grade::Failed(_));
                let label = if is_fail {
                    format!("(Missing Core: {} ({}))", p, letter)
                } else {
                    format!("(Missing Core: {})", p)
                };
                if is_fail {
                    failed.push(label);
                } else {
                    missing.push(label);
                }
            }
        }
    }

    if missing.is_empty() && failed.is_empty() {
        return None;
    }

    Some(MinorShortfall {
        student_id: student_id.to_string(),
        student_name: data.student_name.clone(),
        minor: data.minor.clone(),
        semester: params.current_sem.clone(),
        missing_courses: missing,
        failed_courses: failed,
    })
}

// ── Public entry point ────────────────────────────────────────────────────────

pub fn run(
    records_json: &str,
    params_json: &str,
) -> Result<String, Box<dyn std::error::Error + Send + Sync>> {
    let records: Vec<SpecRecord> = serde_json::from_str(records_json)?;
    let params: SpecParams = serde_json::from_str(params_json)?;

    // Build grade-hierarchy student map (single-threaded O(n) pass)
    let student_map = build_student_map(&records);

    // Parallel evaluation across all students
    let entries: Vec<(&String, &StudentData)> = student_map.iter().collect();

    let results: Vec<(Option<MajorShortfall>, Option<MinorShortfall>)> = entries
        .par_iter()
        .map(|(sid, data)| {
            (
                check_major(sid, data, &params),
                check_minor(sid, data, &params),
            )
        })
        .collect();

    let mut major_shortfalls: Vec<MajorShortfall> = Vec::new();
    let mut minor_shortfalls: Vec<MinorShortfall> = Vec::new();

    for (maj, min) in results {
        if let Some(sf) = maj { major_shortfalls.push(sf); }
        if let Some(sf) = min { minor_shortfalls.push(sf); }
    }

    Ok(serde_json::to_string(&SpecResult {
        major_shortfalls,
        minor_shortfalls,
    })?)
}

#[cfg(test)]
mod negative_prereq_scope_tests {
    use super::run;
    use serde_json::{json, Value};

    fn rec(sid: &str, major: &str, minor: &str, code: &str) -> Value {
        json!({"student_id": sid, "student_name": sid, "major": major, "minor": minor,
               "course_code": code, "grade_result": "Pass", "grade": "A"})
    }

    fn flagged(records: Vec<Value>, params: Value) -> (Vec<String>, Vec<String>) {
        let out: Value = serde_json::from_str(&run(&Value::Array(records).to_string(), &params.to_string()).unwrap()).unwrap();
        let ids = |k: &str| {
            let mut v: Vec<String> = out[k].as_array().unwrap().iter()
                .map(|s| s["student_id"].as_str().unwrap().to_string()).collect();
            v.sort();
            v
        };
        (ids("major_shortfalls"), ids("minor_shortfalls"))
    }

    fn params(major_rule_minor: &str) -> Value {
        json!({
            "study_abroad_map": {}, "core_prereq_map": {}, "current_sem": "Sem 3",
            "mandate_map": {"Economics|Major": ["ECON101"], "Psychology|Minor": ["PSY101"]},
            "major_neg_map": {"Economics": {"ECON101": [{"minor": major_rule_minor, "replacements": ["ECON102"]}]}},
            "minor_neg_map": {"Psychology": {"PSY101": [{"major": "Economics", "replacements": ["PSY102"]}]}},
        })
    }

    #[test]
    fn major_plus_minor_rule_applies_only_to_students_holding_both() {
        let records = vec![
            rec("S1", "Economics", "Psychology", "ECON102"), rec("S1", "Economics", "Psychology", "PSY101"),
            rec("S2", "Economics", "Music", "ECON102"),
            rec("S3", "Economics", "", "ECON102"),
        ];
        let (major, _) = flagged(records, params("Psychology"));
        assert_eq!(major, vec!["S2", "S3"], "only the Economics+Psychology student may use the replacement");
    }

    #[test]
    fn major_only_rule_applies_to_every_student_of_the_major() {
        // The database stores "no minor" as an empty string, not null.
        let records = vec![
            rec("S1", "Economics", "Psychology", "ECON102"), rec("S1", "Economics", "Psychology", "PSY101"),
            rec("S2", "Economics", "Music", "ECON102"),
            rec("S3", "Economics", "", "ECON102"),
            rec("S4", "Finance", "", "ECON102"),
        ];
        let (major, _) = flagged(records, params(""));
        assert!(major.is_empty(), "every Economics student is covered by a major-only rule: {major:?}");
    }

    #[test]
    fn minor_rule_naming_a_major_applies_only_to_that_major() {
        let records = vec![
            rec("E1", "Economics", "Psychology", "PSY102"), rec("E1", "Economics", "Psychology", "ECON101"),
            rec("F1", "Finance", "Psychology", "PSY102"),
        ];
        let (_, minor) = flagged(records, params(""));
        assert_eq!(minor, vec!["F1"], "Finance+Psychology must not use an Economics-scoped replacement");
    }
}
