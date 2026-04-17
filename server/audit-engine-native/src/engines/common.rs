// src/engines/common.rs
// Shared utilities reused across multiple audit engines.
// Wave 1 engines (cgpa.rs, sports.rs) keep their own local copies to avoid
// a large refactor; Wave 2+ engines import from here.

use once_cell::sync::Lazy;
use regex::Regex;

static PERIOD_REGEX: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"(?i)(TERM|SEM)(\d+)").unwrap());

/// Parse a course_offering_id like "PGB2024SEM3" → "Sem-3"
/// Returns None for sports offerings (PUTERM/PUSEM prefix) or no match.
pub fn get_record_period(course_offering_id: Option<&str>) -> Option<String> {
    let id = course_offering_id?;
    if id.starts_with("PUTERM") || id.starts_with("PUSEM") {
        return None;
    }
    let caps = PERIOD_REGEX.captures(id)?;
    let p_type = if caps[1].to_uppercase().starts_with("SEM") { "Sem" } else { "Term" };
    let p_num: u32 = caps[2].parse().ok()?;
    Some(format!("{p_type}-{p_num}"))
}

/// Priority chain for a student's current standing — exact mirror of the JS
/// switch statement used in CGPA, Foundation Core, and EL audit controllers.
pub fn build_chain(max_my_term: u32) -> Vec<String> {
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

/// Extract an integer term number from a JSON value that may be a number or
/// a string (possibly containing non-digit chars like "Sem-3").
pub fn term_val(v: &Option<serde_json::Value>) -> u32 {
    match v {
        Some(serde_json::Value::Number(n)) => n.as_f64().unwrap_or(0.0) as u32,
        Some(serde_json::Value::String(s)) => {
            let digits: String = s.chars().filter(|c| c.is_ascii_digit()).collect();
            digits.parse::<u32>().unwrap_or(0)
        }
        _ => 0,
    }
}
