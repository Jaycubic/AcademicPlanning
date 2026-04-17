// src/engines/uok.rs

use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

#[derive(Deserialize, Clone)]
pub struct UokRecord {
    pub student_id: String,
    pub student_name: Option<String>,
    pub pe_group_name: Option<String>,
    pub course_code: Option<String>,
    pub grade_result: Option<serde_json::Value>, 
    pub grade: Option<String>,
    pub my_term: Option<serde_json::Value>, 
}

#[derive(Deserialize)]
pub struct UokParams {
    pub year_context: String, // "year1" or "global"
    pub max_my_term: u32,     // e.g. 2
}

#[derive(Serialize)]
pub struct UokResult {
    pub student_id: String,
    pub student_name: String,
    pub uok: String,
    pub count: usize,
    pub shortfall_detail: String,
}

// ── Year 1 context ────────────────────────────────────────────────────────────

struct Year1CourseInfo {
    all_grades: HashSet<String>,
    grades_in_range: HashSet<String>,
    letter_grade: String,
}

struct Year1StudentData {
    name: String,
    max_term_in_records: u32,
    uok_data: HashMap<String, HashMap<String, Year1CourseInfo>>,
}

fn parse_term(v: &Option<serde_json::Value>) -> u32 {
    match v {
        Some(serde_json::Value::Number(n)) => n.as_u64().unwrap_or(0) as u32,
        Some(serde_json::Value::String(s)) => s.parse().unwrap_or(0),
        _ => 0,
    }
}

fn parse_grade(v: &Option<serde_json::Value>) -> String {
    match v {
        Some(serde_json::Value::String(s)) => s.clone(),
        Some(serde_json::Value::Null) => "Enrolled".to_string(), // treated similarly to null/""
        None => "Enrolled".to_string(),
        _ => "".to_string(),
    }
}

fn run_year1(records: &[UokRecord], params: &UokParams) -> Vec<UokResult> {
    let mut student_map: HashMap<String, Year1StudentData> = HashMap::with_capacity(512);

    for r in records {
        if let Some(pe_group) = &r.pe_group_name {
            if pe_group.trim().is_empty() {
                continue;
            }
            let uok_name = pe_group.trim().to_string();
            let code = r.course_code.clone().unwrap_or_default();
            if code.is_empty() {
                continue;
            }

            let term_val = parse_term(&r.my_term);
            let grade_result = parse_grade(&r.grade_result);

            let entry = student_map.entry(r.student_id.clone()).or_insert_with(|| Year1StudentData {
                name: r.student_name.clone().unwrap_or_default(),
                max_term_in_records: 0,
                uok_data: HashMap::new(),
            });

            if term_val > entry.max_term_in_records {
                entry.max_term_in_records = term_val;
            }

            let courses = entry.uok_data.entry(uok_name).or_insert_with(HashMap::new);
            let info = courses.entry(code).or_insert_with(|| Year1CourseInfo {
                all_grades: HashSet::new(),
                grades_in_range: HashSet::new(),
                letter_grade: String::new(),
            });

            info.all_grades.insert(grade_result.clone());
            if term_val <= params.max_my_term {
                info.grades_in_range.insert(grade_result.clone());
            }
            if grade_result.eq_ignore_ascii_case("fail") {
                info.letter_grade = r.grade.clone().unwrap_or_else(|| "F".to_string());
            }
        }
    }

    let results: Vec<Vec<UokResult>> = student_map
        .into_par_iter()
        .map(|(student_id, data)| {
            let is_repeater = data.max_term_in_records > 2;
            let mut student_results = Vec::new();

            for (uok_name, courses) in data.uok_data {
                let mut failed_courses = Vec::new();
                let mut cleared_count = 0;

                for (code, info) in courses {
                    let has_pass = info.all_grades.iter().any(|g| g.eq_ignore_ascii_case("pass"));
                    let has_enrolled = info.all_grades.iter().any(|g| g.eq_ignore_ascii_case("enrolled") || g.is_empty());
                    
                    if has_pass || has_enrolled {
                        cleared_count += 1;
                    } else {
                        let grades_to_consider = if is_repeater {
                            &info.all_grades
                        } else {
                            &info.grades_in_range
                        };
                        
                        if grades_to_consider.iter().any(|g| g.eq_ignore_ascii_case("fail")) {
                            let letter = if info.letter_grade.is_empty() { "F" } else { &info.letter_grade };
                            failed_courses.push(format!("{} ({})", code, letter));
                        }
                    }
                }

                if !failed_courses.is_empty() {
                    student_results.push(UokResult {
                        student_id: student_id.clone(),
                        student_name: data.name.clone(),
                        uok: uok_name,
                        count: cleared_count,
                        shortfall_detail: format!("Failed: {}", failed_courses.join(", ")),
                    });
                }
            }
            student_results
        })
        .collect();

    results.into_iter().flatten().collect()
}

// ── Global context ─────────────────────────────────────────────────────────────

struct GlobalStudentData {
    name: String,
    uok_passed: HashMap<String, HashSet<String>>,
    uok_attempted: HashMap<String, HashMap<String, String>>,
}

fn run_global(records: &[UokRecord]) -> Vec<UokResult> {
    let mut student_map: HashMap<String, GlobalStudentData> = HashMap::with_capacity(512);

    for r in records {
        if let Some(pe_group) = &r.pe_group_name {
            if pe_group.trim().is_empty() {
                continue;
            }
            let uok_name = pe_group.trim().to_string();
            let code = r.course_code.clone().unwrap_or_default();
            if code.is_empty() {
                continue;
            }

            let grade_result = parse_grade(&r.grade_result);
            let letter_grade = r.grade.clone().unwrap_or_else(|| "F".to_string());

            let entry = student_map.entry(r.student_id.clone()).or_insert_with(|| GlobalStudentData {
                name: r.student_name.clone().unwrap_or_default(),
                uok_passed: HashMap::new(),
                uok_attempted: HashMap::new(),
            });

            let passed_set = entry.uok_passed.entry(uok_name.clone()).or_insert_with(HashSet::new);
            let attempted_map = entry.uok_attempted.entry(uok_name).or_insert_with(HashMap::new);

            attempted_map.insert(code.clone(), letter_grade);
            if grade_result.eq_ignore_ascii_case("pass") || grade_result.eq_ignore_ascii_case("enrolled") || grade_result.is_empty() {
                passed_set.insert(code);
            }
        }
    }

    let results: Vec<Vec<UokResult>> = student_map
        .into_par_iter()
        .map(|(student_id, data)| {
            let mut student_results = Vec::new();

            for (uok_name, attempted_map) in data.uok_attempted {
                let passed_set = data.uok_passed.get(&uok_name).cloned().unwrap_or_default();
                let count = passed_set.len();

                if count < 2 {
                    let mut failed_courses = Vec::new();
                    for (code, grade_letter) in attempted_map {
                        if !passed_set.contains(&code) {
                            failed_courses.push(format!("{} ({})", code, grade_letter));
                        }
                    }
                    
                    let shortfall_detail = if failed_courses.is_empty() {
                        "NOT COMPLETED".to_string()
                    } else {
                        format!("Failed: {}", failed_courses.join(", "))
                    };

                    student_results.push(UokResult {
                        student_id: student_id.clone(),
                        student_name: data.name.clone(),
                        uok: uok_name,
                        count,
                        shortfall_detail,
                    });
                }
            }
            student_results
        })
        .collect();

    results.into_iter().flatten().collect()
}

pub fn run(
    records_json: &str,
    params_json: &str,
) -> Result<String, Box<dyn std::error::Error + Send + Sync>> {
    let records: Vec<UokRecord> = serde_json::from_str(records_json)?;
    let params: UokParams = serde_json::from_str(params_json)?;

    let results = if params.year_context == "year1" {
        run_year1(&records, &params)
    } else {
        run_global(&records)
    };

    Ok(serde_json::to_string(&results)?)
}
