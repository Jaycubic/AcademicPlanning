// src/engines/cgpa.rs
//
// Rust port of cgpaAuditingController.js → triggerCgpaAudit (Steps 2-3).
//
// Node.js is responsible for:
//   • Sequelize findAll() to fetch `audits` rows
//   • Calling this function with JSON-serialised rows
//   • Upserting the returned flagged records back to the DB
//   • AuditManager lock / progress updates
//
// This module only does the pure CPU computation:
//   1.  Group records by student_id, track maxMyTerm + latestRecord
//   2.  Build priority chain from maxMyTerm (mirrors JS switch statement)
//   3.  Walk chain to find the most relevant GPA record
//   4.  Fallback to the highest-term record that has a GPA
//   5.  Flag student if GPA < 5.00

use once_cell::sync::Lazy;
use rayon::prelude::*;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

// ── Compiled regexes (initialised once, reused across calls) ─────────────────

/// Matches TERM or SEM followed by digits inside a course_offering_id.
/// e.g. "PGB2024TERM3" → ("TERM", "3")
static PERIOD_REGEX: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"(?i)(TERM|SEM)(\d+)").unwrap());

/// Extracts "YYYY/YY" from term_name like "2024/25S1" or "2024/25 Sem 1"
static YEAR_REGEX: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"^(\d{4}/\d{2})").unwrap());

// ── Input / Output types ──────────────────────────────────────────────────────

/// One row from DegreeProgressAudit (raw Sequelize output).
/// Nullable DB columns are `Option<_>`.
/// Numeric DB values that Sequelize may emit as JSON numbers OR strings
/// are kept as `serde_json::Value` so we can handle both.
#[derive(Deserialize, Clone)]
pub struct CgpaRecord {
    pub student_id: String,
    pub student_name: Option<String>,
    /// May be a JSON number or a numeric string from the DB
    pub cumulative_gpa: Option<serde_json::Value>,
    /// May be a JSON number (int) or a string like "3"
    pub my_term: Option<serde_json::Value>,
    pub course_offering_id: Option<String>,
    pub term_name: Option<String>,
}

#[derive(Deserialize)]
#[allow(dead_code)] // `batch` is part of the incoming JSON contract; not used in compute loop
struct Params {
    batch: String,
}

/// One student returned to Node.js when GPA < 5.00
#[derive(Serialize)]
pub struct FlaggedCgpa {
    pub student_id: String,
    pub student_name: String,
    pub gpa: f64,
    pub period: String,
    pub academic_year: String,
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/// Extract an integer term number from a JSON value that may be a number or
/// a string potentially containing non-digit characters (e.g. "Sem-3").
fn term_val(v: &Option<serde_json::Value>) -> u32 {
    match v {
        Some(serde_json::Value::Number(n)) => n.as_f64().unwrap_or(0.0) as u32,
        Some(serde_json::Value::String(s)) => {
            // Strip anything that isn't a digit then parse
            let digits: String = s.chars().filter(|c| c.is_ascii_digit()).collect();
            digits.parse::<u32>().unwrap_or(0)
        }
        _ => 0,
    }
}

/// Extract a floating-point GPA from a JSON value that may be a number or
/// a string (Sequelize sometimes stringifies NUMERIC/DECIMAL columns).
fn parse_gpa(v: &Option<serde_json::Value>) -> Option<f64> {
    match v {
        Some(serde_json::Value::Number(n)) => n.as_f64(),
        Some(serde_json::Value::String(s)) => s.trim().parse::<f64>().ok(),
        _ => None,
    }
}

/// Map a course_offering_id to its period label, mirroring `getRecordPeriod` in JS.
/// Returns None for sports-only offerings (PUTERM/PUSEM prefix) or if no match.
fn get_record_period(id: &Option<String>) -> Option<String> {
    let id = id.as_deref()?;
    // Sports-only offerings — skip
    if id.starts_with("PUTERM") || id.starts_with("PUSEM") {
        return None;
    }
    let caps = PERIOD_REGEX.captures(id)?;
    let p_type = if caps[1].to_uppercase().starts_with("SEM") {
        "Sem"
    } else {
        "Term"
    };
    let p_num: u32 = caps[2].parse().ok()?;
    Some(format!("{p_type}-{p_num}"))
}

/// Detect academic year string from a term_name like "2024/25S1".
fn detect_academic_year(term_name: &Option<String>) -> String {
    term_name
        .as_deref()
        .and_then(|tn| {
            if let Some(caps) = YEAR_REGEX.captures(tn) {
                Some(caps[1].replace('/', "-"))
            } else {
                // Return the whole string if pattern doesn't match
                Some(tn.to_string())
            }
        })
        .unwrap_or_else(|| "N/A".to_string())
}

/// Build the priority chain for a given maxMyTerm — exact mirror of the JS
/// switch statement in cgpaAuditingController.js.
fn build_chain(max_my_term: u32) -> Vec<String> {
    match max_my_term {
        1  => vec!["Term-2".into(), "Term-1".into()],
        2  => vec!["Term-4".into(), "Term-3".into()],
        3  => vec!["Internship-1".into(), "Term-4".into()],
        4  => vec!["Sem-3".into(), "Internship-1".into(), "Term-4".into()],
        5  => vec!["Sem-4".into(), "Sem-3".into()],
        6  => vec!["Internship-2".into(), "Sem-4".into()],
        7  => vec!["Sem-5".into(), "Internship-2".into()],
        8  => vec!["Sem-6".into(), "Sem-5".into()],
        9  => vec!["Sem-7".into(), "Sem-6".into()],
        10 => vec!["Sem-8".into(), "Sem-7".into()],
        n  => vec![format!("Sem-{n}"), format!("Sem-{}", n.saturating_sub(1))],
    }
}

// ── Per-student state (accumulates while building the HashMap) ────────────────

struct StudentData {
    student_name: String,
    records: Vec<CgpaRecord>,
    max_my_term: u32,
    latest_record: Option<CgpaRecord>,
}

// ── Public entry point ────────────────────────────────────────────────────────

pub fn run(
    records_json: &str,
    params_json: &str,
) -> Result<String, Box<dyn std::error::Error + Send + Sync>> {
    let records: Vec<CgpaRecord> = serde_json::from_str(records_json)?;
    let _params: Params = serde_json::from_str(params_json)?;

    // ── Step 1: Group by student_id, track maxMyTerm & latestRecord ───────────
    let mut student_map: HashMap<String, StudentData> = HashMap::with_capacity(512);

    for record in &records {
        let tv = term_val(&record.my_term);
        let entry = student_map
            .entry(record.student_id.clone())
            .or_insert_with(|| StudentData {
                student_name: record.student_name.clone().unwrap_or_default(),
                records: Vec::new(),
                max_my_term: 0,
                latest_record: None,
            });

        entry.records.push(record.clone());

        if tv > entry.max_my_term {
            entry.max_my_term = tv;
            entry.latest_record = Some(record.clone());
        }
    }

    // ── Step 2-3: Process students in parallel via Rayon ─────────────────────
    let student_entries: Vec<(String, StudentData)> = student_map.into_iter().collect();

    let flagged: Vec<FlaggedCgpa> = student_entries
        .into_par_iter()
        .filter_map(|(student_id, data)| {
            if data.max_my_term == 0 {
                return None; // No valid term data
            }

            // Detect academic year from the latest record's term_name
            let academic_year = detect_academic_year(
                &data.latest_record.as_ref().and_then(|r| r.term_name.clone()),
            );

            // Build priority chain exactly as the JS switch statement
            let chain = build_chain(data.max_my_term);

            // Walk chain — find first period that has a GPA record
            let mut found_gpa: Option<f64> = None;
            let mut found_period: Option<String> = None;

            'chain: for target_period in &chain {
                let candidate = if target_period.starts_with("Internship") {
                    // Internship periods are matched by my_term number (3 or 6)
                    let target_num: u32 = if target_period == "Internship-1" { 3 } else { 6 };
                    data.records.iter().find(|r| {
                        term_val(&r.my_term) == target_num
                            && parse_gpa(&r.cumulative_gpa).is_some()
                    })
                } else {
                    // Term/Sem periods matched via course_offering_id parsing
                    data.records.iter().find(|r| {
                        get_record_period(&r.course_offering_id).as_deref()
                            == Some(target_period.as_str())
                            && parse_gpa(&r.cumulative_gpa).is_some()
                    })
                };

                if let Some(rec) = candidate {
                    found_gpa = parse_gpa(&rec.cumulative_gpa);
                    found_period = Some(target_period.clone());
                    break 'chain;
                }
            }

            // Fallback: take the highest my_term record that has any GPA value
            if found_gpa.is_none() {
                let mut with_gpa: Vec<&CgpaRecord> = data
                    .records
                    .iter()
                    .filter(|r| parse_gpa(&r.cumulative_gpa).is_some())
                    .collect();
                with_gpa.sort_by_key(|r| std::cmp::Reverse(term_val(&r.my_term)));

                if let Some(rec) = with_gpa.first() {
                    found_gpa = parse_gpa(&rec.cumulative_gpa);
                    found_period = Some(
                        get_record_period(&rec.course_offering_id)
                            .unwrap_or_else(|| format!("Term-{}", term_val(&rec.my_term))),
                    );
                }
            }

            // Emit flagged entry only if GPA is valid and below threshold
            if let (Some(gpa), Some(period)) = (found_gpa, found_period) {
                if gpa.is_finite() && gpa < 5.0 {
                    return Some(FlaggedCgpa {
                        student_id,
                        student_name: data.student_name,
                        gpa,
                        period,
                        academic_year,
                    });
                }
            }

            None
        })
        .collect();

    Ok(serde_json::to_string(&flagged)?)
}
