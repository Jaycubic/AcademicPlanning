// src/engines/pg_global_mandate.rs

use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

#[derive(Deserialize, Clone)]
pub struct PgGlobalMandateRecord {
    pub student_id: String,
    pub student_name: Option<String>,
    pub major: Option<String>,
    pub minor: Option<String>,
    pub course_code: Option<String>,
    pub grade_result: Option<serde_json::Value>, 
    pub grade: Option<String>,
}

#[derive(Deserialize)]
pub struct PgGlobalMandateStudent {
    pub student_id: String,
    pub student_name: Option<String>,
    pub major: Option<String>,
    pub minor: Option<String>,
}

#[derive(Deserialize)]
pub struct PgGlobalMandateParams {
    global_mandates: Vec<String>,
}

#[derive(Serialize)]
pub struct PgGlobalMandateResult {
    pub student_id: String,
    pub student_name: String,
    pub major: String,
    pub minor: String,
    pub missing_courses: Vec<String>,
    pub failed_courses: Vec<String>,
}

struct StudentData {
    name: String,
    major: String,
    minor: String,
    courses: HashMap<String, CourseGrade>,
}

struct CourseGrade {
    result: String,
    letter: String,
}

fn is_pass(val: &str) -> bool {
    val.trim().eq_ignore_ascii_case("pass")
}

fn is_enrolled(val: &str) -> bool {
    val.is_empty() || val.trim().eq_ignore_ascii_case("enrolled")
}

fn parse_grade(v: &Option<serde_json::Value>) -> String {
    match v {
        Some(serde_json::Value::String(s)) => s.clone(),
        Some(serde_json::Value::Null) => "Enrolled".to_string(),
        None => "Enrolled".to_string(),
        _ => "".to_string(),
    }
}

pub fn run(
    records_json: &str,
    students_json: &str,
    params_json: &str,
) -> Result<String, Box<dyn std::error::Error + Send + Sync>> {
    let records: Vec<PgGlobalMandateRecord> = serde_json::from_str(records_json)?;
    let students: Vec<PgGlobalMandateStudent> = serde_json::from_str(students_json)?;
    let params: PgGlobalMandateParams = serde_json::from_str(params_json)?;

    let mut student_map: HashMap<String, StudentData> = HashMap::with_capacity(512);

    for s in students {
        student_map.insert(s.student_id.clone(), StudentData {
            name: s.student_name.unwrap_or_default(),
            major: s.major.as_deref().unwrap_or("").trim().to_string(),
            minor: s.minor.as_deref().unwrap_or("").trim().to_string(),
            courses: HashMap::new(),
        });
    }

    for r in records {
        let entry = match student_map.get_mut(&r.student_id) {
            Some(e) => e,
            None => {
                // If not in students roster, we can insert or ignore. Let's insert.
                student_map.entry(r.student_id.clone()).or_insert_with(|| StudentData {
                    name: r.student_name.clone().unwrap_or_default(),
                    major: r.major.as_deref().unwrap_or("").trim().to_string(),
                    minor: r.minor.as_deref().unwrap_or("").trim().to_string(),
                    courses: HashMap::new(),
                })
            }
        };

        let code = r.course_code.clone().map(|c| c.to_uppercase()).unwrap_or_default();
        if code.is_empty() {
            continue;
        }

        let new_grade = parse_grade(&r.grade_result);
        let current_grade = entry.courses.get(&code);

        let should_update = match current_grade {
            None => true,
            Some(curr) => {
                if !is_pass(&curr.result) {
                    if is_pass(&new_grade) {
                        true
                    } else {
                        is_enrolled(&new_grade) && !is_enrolled(&curr.result)
                    }
                } else {
                    false
                }
            }
        };

        if should_update {
            entry.courses.insert(code, CourseGrade {
                result: new_grade,
                letter: r.grade.clone().unwrap_or_else(|| "F".to_string()),
            });
        }
    }

    let mandates: Vec<String> = params.global_mandates.iter().map(|s| s.to_uppercase()).collect();

    let results: Vec<PgGlobalMandateResult> = student_map
        .into_par_iter()
        .filter_map(|(student_id, data)| {
            let mut missing = Vec::new();
            let mut failed = Vec::new();

            for req_code in &mandates {
                if let Some(grade_info) = data.courses.get(req_code) {
                    if !is_pass(&grade_info.result) && !is_enrolled(&grade_info.result) {
                        failed.push(format!("{} ({})", req_code, grade_info.letter));
                    }
                } else {
                    missing.push(req_code.clone());
                }
            }

            if missing.is_empty() && failed.is_empty() {
                None
            } else {
                Some(PgGlobalMandateResult {
                    student_id,
                    student_name: data.name,
                    major: data.major,
                    minor: data.minor,
                    missing_courses: missing,
                    failed_courses: failed,
                })
            }
        })
        .collect();

    Ok(serde_json::to_string(&results)?)
}
