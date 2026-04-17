// src/engines/others_shortfall.rs

use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

#[derive(Deserialize, Clone)]
pub struct OthersRecord {
    pub student_id: String,
    pub student_name: Option<String>,
    pub major: Option<String>,
    pub minor: Option<String>,
    pub course_code: Option<String>,
    pub grade_result: Option<serde_json::Value>, 
    pub grade: Option<String>,
}

#[derive(Deserialize)]
struct MajorNegRule {
    #[allow(dead_code)]
    minor: Option<String>,
    replacements: Vec<String>,
}

#[derive(Deserialize)]
struct MinorNegRule {
    #[allow(dead_code)]
    major: Option<String>,
    replacements: Vec<String>,
}

#[derive(Deserialize)]
pub struct OthersParams {
    prereq_map: HashMap<String, String>,
    major_neg_map: HashMap<String, HashMap<String, Vec<MajorNegRule>>>,
    minor_neg_map: HashMap<String, HashMap<String, Vec<MinorNegRule>>>,
}

#[derive(Serialize)]
pub struct OthersResult {
    pub student_id: String,
    pub student_name: String,
    pub shortfall_detail: String,
}

struct StudentData {
    name: String,
    major: String,
    minor: String,
    courses: HashMap<String, String>,       // grade_result
    course_letters: HashMap<String, String>, // grade
}

fn clean_spec_field(s: &str) -> String {
    let cleaned = s
        .replace("Undeclared Major", "")
        .replace("Undeclared Minor", "");
    cleaned.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn parse_grade(v: &Option<serde_json::Value>) -> String {
    match v {
        Some(serde_json::Value::String(s)) => s.clone(),
        Some(serde_json::Value::Null) => "Enrolled".to_string(), // treated similarly to null/""
        None => "Enrolled".to_string(),
        _ => "".to_string(),
    }
}

fn is_pass(val: &str) -> bool {
    val.trim().eq_ignore_ascii_case("pass")
}

fn is_enrolled(val: &str) -> bool {
    val.is_empty() || val.trim().eq_ignore_ascii_case("enrolled")
}

fn evaluate_prereq_string(
    prereq_str: &str,
    student_courses: &HashMap<String, String>,
    student_course_letters: &HashMap<String, String>,
    student_major: &str,
    student_minor: &str,
    major_neg_map: &HashMap<String, HashMap<String, Vec<MajorNegRule>>>,
    minor_neg_map: &HashMap<String, HashMap<String, Vec<MinorNegRule>>>,
) -> Vec<String> {
    if prereq_str.trim().is_empty() {
        return Vec::new();
    }

    let clean_str = prereq_str.to_uppercase().replace(char::is_whitespace, "");
    let and_groups = clean_str.split('&');
    let mut missing_log = Vec::new();

    for group in and_groups {
        if group.is_empty() {
            continue;
        }

        let or_options: Vec<&str> = group.split('/').collect();
        let mut group_satisfied = false;

        for option in &or_options {
            let course_code = option.trim();
            if course_code.is_empty() {
                continue;
            }

            // Check original course first
            if let Some(grade_status) = student_courses.get(course_code) {
                if is_pass(grade_status) || is_enrolled(grade_status) {
                    group_satisfied = true;
                    break;
                }
            } else {
                // Not found, check replacements
                let mut all_replacements = HashSet::new();

                if let Some(major_rules) = major_neg_map.get(student_major).and_then(|m| m.get(course_code)) {
                    for r in major_rules {
                        let minor_matches = r.minor.as_deref().unwrap_or(student_minor) == student_minor;
                        if minor_matches {
                            for rep in &r.replacements {
                                all_replacements.insert(rep.to_uppercase());
                            }
                        }
                    }
                }

                if let Some(minor_rules) = minor_neg_map.get(student_minor).and_then(|m| m.get(course_code)) {
                    for r in minor_rules {
                        let major_matches = r.major.as_deref().unwrap_or(student_major) == student_major;
                        if major_matches {
                            for rep in &r.replacements {
                                all_replacements.insert(rep.to_uppercase());
                            }
                        }
                    }
                }

                let mut has_valid_replacement = false;
                for rep in all_replacements {
                    if let Some(grade_status) = student_courses.get(&rep) {
                        if is_pass(grade_status) || is_enrolled(grade_status) {
                            has_valid_replacement = true;
                            break;
                        }
                    }
                }

                if has_valid_replacement {
                    group_satisfied = true;
                    break;
                }
            }
        }

        if !group_satisfied {
            if or_options.len() > 1 {
                missing_log.push(format!("Missing one of: {}", or_options.join(" OR ")));
            } else {
                let course_code = or_options[0];
                if let Some(_grade_status) = student_courses.get(course_code) {
                    let letter = student_course_letters.get(course_code).map(String::as_str).unwrap_or("F");
                    missing_log.push(format!("Failed: {} ({})", course_code, letter));
                } else {
                    missing_log.push(format!("Missing: {}", course_code));
                }
            }
        }
    }

    missing_log
}

pub fn run(
    records_json: &str,
    params_json: &str,
) -> Result<String, Box<dyn std::error::Error + Send + Sync>> {
    let records: Vec<OthersRecord> = serde_json::from_str(records_json)?;
    let params: OthersParams = serde_json::from_str(params_json)?;

    let mut student_map: HashMap<String, StudentData> = HashMap::with_capacity(512);

    for r in records {
        let code = r.course_code.clone().map(|c| c.to_uppercase()).unwrap_or_default();
        if code.is_empty() {
            continue;
        }

        let entry = student_map.entry(r.student_id.clone()).or_insert_with(|| StudentData {
            name: r.student_name.clone().unwrap_or_default(),
            major: clean_spec_field(r.major.as_deref().unwrap_or("")),
            minor: clean_spec_field(r.minor.as_deref().unwrap_or("")),
            courses: HashMap::new(),
            course_letters: HashMap::new(),
        });

        let current_grade = entry.courses.get(&code);
        let new_grade = parse_grade(&r.grade_result);

        let should_update = match current_grade {
            None => true,
            Some(curr) => {
                if !is_pass(curr) {
                    if is_pass(&new_grade) {
                        true
                    } else {
                        is_enrolled(&new_grade) && !is_enrolled(curr)
                    }
                } else {
                    false
                }
            }
        };

        if should_update {
            entry.courses.insert(code.clone(), new_grade);
            entry.course_letters.insert(code, r.grade.clone().unwrap_or_else(|| "F".to_string()));
        }
    }

    let results: Vec<OthersResult> = student_map
        .into_par_iter()
        .filter_map(|(student_id, data)| {
            let mut student_shortfalls: Vec<String> = Vec::new();

            for course_code in data.courses.keys() {
                if let Some(req_string) = params.prereq_map.get(course_code) {
                    let missing_log = evaluate_prereq_string(
                        req_string,
                        &data.courses,
                        &data.course_letters,
                        &data.major,
                        &data.minor,
                        &params.major_neg_map,
                        &params.minor_neg_map,
                    );

                    if !missing_log.is_empty() {
                        student_shortfalls.push(format!("For {}: [{}]", course_code, missing_log.join(" | ")));
                    }
                }
            }

            if student_shortfalls.is_empty() {
                None
            } else {
                Some(OthersResult {
                    student_id,
                    student_name: data.name,
                    shortfall_detail: student_shortfalls.join("\n"),
                })
            }
        })
        .collect();

    Ok(serde_json::to_string(&results)?)
}
