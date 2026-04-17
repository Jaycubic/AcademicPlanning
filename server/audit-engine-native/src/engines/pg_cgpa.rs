// src/engines/pg_cgpa.rs

use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use regex::Regex;

#[derive(Deserialize, Clone)]
pub struct PgCgpaRecord {
    pub student_id: String,
    pub student_name: Option<String>,
    pub cumulative_gpa: Option<String>,
    pub my_term: Option<serde_json::Value>,
    pub course_offering_id: Option<String>,
    pub term_name: Option<String>,
}

#[derive(Serialize)]
pub struct PgCgpaResult {
    pub student_id: String,
    pub student_name: String,
    pub gpa: f64,
    pub period: String,
}

struct ParsedRecord {
    record: PgCgpaRecord,
    term_num: u32,
}

fn parse_term(v: &Option<serde_json::Value>) -> u32 {
    let s = match v {
        Some(serde_json::Value::Number(n)) => return n.as_u64().unwrap_or(0) as u32,
        Some(serde_json::Value::String(s)) => s.clone(),
        _ => return 0,
    };
    let digits: String = s.chars().filter(|c| c.is_ascii_digit()).collect();
    if digits.is_empty() { 0 } else { digits.parse().unwrap_or(0) }
}

pub fn run(
    records_json: &str,
    _params_json: &str,
) -> Result<String, Box<dyn std::error::Error + Send + Sync>> {
    let records: Vec<PgCgpaRecord> = serde_json::from_str(records_json)?;

    let mut student_map: HashMap<String, Vec<ParsedRecord>> = HashMap::with_capacity(512);

    for r in records {
        let term_num = parse_term(&r.my_term);
        let id = r.student_id.clone();
        student_map.entry(id).or_default().push(ParsedRecord {
            record: r,
            term_num,
        });
    }

    let re_period = Regex::new(r"(?i)(TERM|SEM)(\d+)").unwrap();

    let results: Vec<PgCgpaResult> = student_map
        .into_par_iter()
        .filter_map(|(student_id, mut parsed_records)| {
            // Sort records by term_num DESC
            parsed_records.sort_by(|a, b| b.term_num.cmp(&a.term_num));

            // Find the latest valid GPA
            for pr in parsed_records {
                if let Some(gpa_str) = &pr.record.cumulative_gpa {
                    if !gpa_str.is_empty() {
                        if let Ok(gpa_val) = gpa_str.parse::<f64>() {
                            if gpa_val < 5.00 {
                                // Determine period
                                let mut period = format!("Term-{}", pr.term_num);
                                if let Some(off_id) = &pr.record.course_offering_id {
                                    if let Some(caps) = re_period.captures(off_id) {
                                        let p_type = if caps[1].to_uppercase().starts_with("SEM") {
                                            "Sem"
                                        } else {
                                            "Term"
                                        };
                                        period = format!("{}-{}", p_type, &caps[2]);
                                    }
                                }

                                return Some(PgCgpaResult {
                                    student_id,
                                    student_name: pr.record.student_name.clone().unwrap_or_default(),
                                    gpa: gpa_val,
                                    period,
                                });
                            }
                            // Valid GPA but >= 5.00, stop checking older records
                            break;
                        }
                    }
                }
            }
            None
        })
        .collect();

    Ok(serde_json::to_string(&results)?)
}
