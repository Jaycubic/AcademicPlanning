// src/engines/others_shortfall.rs

use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

use super::common::neg_scope_matches;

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
    minor: Option<String>,
    replacements: Vec<String>,
}

#[derive(Deserialize)]
struct MinorNegRule {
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
                        let minor_matches = neg_scope_matches(r.minor.as_deref(), student_minor);
                        if minor_matches {
                            for rep in &r.replacements {
                                all_replacements.insert(rep.to_uppercase());
                            }
                        }
                    }
                }

                if let Some(minor_rules) = minor_neg_map.get(student_minor).and_then(|m| m.get(course_code)) {
                    for r in minor_rules {
                        let major_matches = neg_scope_matches(r.major.as_deref(), student_major);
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
                // Show the grade of every option the student attempted and failed, so a failed course is not
                // mistaken for one never taken: "Missing one of: ECON101 (failed: R) OR ECON102"
                let shown: Vec<String> = or_options
                    .iter()
                    .map(|opt| {
                        let code = opt.trim();
                        if student_courses.contains_key(code) {
                            let letter = student_course_letters.get(code).map(String::as_str).unwrap_or("F");
                            format!("{} (failed: {})", code, letter)
                        } else {
                            code.to_string()
                        }
                    })
                    .collect();
                missing_log.push(format!("Missing one of: {}", shown.join(" OR ")));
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

#[cfg(test)]
mod negative_prereq_scope_tests {
    use super::run;
    use serde_json::{json, Value};

    fn rec(sid: &str, major: &str, minor: &str, code: &str) -> Value {
        json!({"student_id": sid, "student_name": sid, "major": major, "minor": minor,
               "course_code": code, "grade_result": "Pass", "grade": "A"})
    }

    fn flagged(records: Vec<Value>, major_rule_minor: &str, minor_rule_major: &str) -> Vec<String> {
        let params = json!({
            "prereq_map": {"ADV200": "BASE100"},
            "major_neg_map": {"Economics": {"BASE100": [{"minor": major_rule_minor, "replacements": ["ALT100"]}]}},
            "minor_neg_map": {"Psychology": {"BASE100": [{"major": minor_rule_major, "replacements": ["ALT200"]}]}},
        });
        let out: Value = serde_json::from_str(&run(&Value::Array(records).to_string(), &params.to_string()).unwrap()).unwrap();
        let mut ids: Vec<String> = out.as_array().unwrap().iter()
            .map(|s| s["student_id"].as_str().unwrap().to_string()).collect();
        ids.sort();
        ids
    }

    #[test]
    fn major_only_rule_covers_students_who_also_have_a_minor() {
        let records = vec![
            rec("A", "Economics", "Music", "ADV200"), rec("A", "Economics", "Music", "ALT100"),
            rec("B", "Finance", "", "ADV200"), rec("B", "Finance", "", "ALT100"),
        ];
        // empty-string minor == "rule not scoped on a minor"
        assert_eq!(flagged(records, "", ""), vec!["B"]);
    }

    #[test]
    fn major_plus_minor_rule_needs_both() {
        let records = vec![
            rec("C", "Economics", "Psychology", "ADV200"), rec("C", "Economics", "Psychology", "ALT100"),
            rec("D", "Economics", "Music", "ADV200"), rec("D", "Economics", "Music", "ALT100"),
        ];
        assert_eq!(flagged(records, "Psychology", ""), vec!["D"]);
    }

    #[test]
    fn minor_only_rule_covers_every_student_of_the_minor() {
        let records = vec![
            rec("E", "Finance", "Psychology", "ADV200"), rec("E", "Finance", "Psychology", "ALT200"),
            rec("F", "Finance", "Music", "ADV200"), rec("F", "Finance", "Music", "ALT200"),
        ];
        assert_eq!(flagged(records, "", ""), vec!["F"]);
    }

    fn detail(records: Vec<Value>, prereq: &str) -> String {
        let params = json!({"prereq_map": {"ADV200": prereq}, "major_neg_map": {}, "minor_neg_map": {}});
        let out: Value = serde_json::from_str(&run(&Value::Array(records).to_string(), &params.to_string()).unwrap()).unwrap();
        out.as_array().unwrap().iter()
            .map(|s| s["shortfall_detail"].as_str().unwrap().to_string())
            .collect::<Vec<_>>().join("
")
    }

    fn failed(sid: &str, code: &str, letter: &str) -> Value {
        json!({"student_id": sid, "student_name": sid, "major": "Economics", "minor": "",
               "course_code": code, "grade_result": "Fail", "grade": letter})
    }

    #[test]
    fn or_group_shows_the_failed_grade_of_each_option_the_student_failed() {
        let d = detail(vec![rec("A", "Economics", "", "ADV200"), failed("A", "BASE100", "R")], "BASE100/ALT100");
        assert!(d.contains("Missing one of: BASE100 (failed: R) OR ALT100"), "{d}");
    }

    #[test]
    fn or_group_shows_every_failed_option_with_its_own_grade() {
        let d = detail(
            vec![rec("A", "Economics", "", "ADV200"), failed("A", "BASE100", "F"), failed("A", "ALT100", "U")],
            "BASE100/ALT100/NEW300",
        );
        assert!(d.contains("Missing one of: BASE100 (failed: F) OR ALT100 (failed: U) OR NEW300"), "{d}");
    }

    #[test]
    fn or_group_with_no_attempts_is_unchanged() {
        let d = detail(vec![rec("A", "Economics", "", "ADV200")], "BASE100/ALT100");
        assert!(d.contains("Missing one of: BASE100 OR ALT100"), "{d}");
        assert!(!d.contains("failed:"), "{d}");
    }
}
