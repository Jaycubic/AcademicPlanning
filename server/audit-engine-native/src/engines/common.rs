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

/// Strict scope check for a negative-prerequisite rule.
/// `rule_scope` is the rule's own minor (when matching on a student's major) or major (when matching on a
/// student's minor). The database stores "not set" as an empty string, so None / "" / whitespace all mean
/// "this rule is not scoped on that side" and apply to every student; any real value must equal the student's
/// value exactly (names compared after trimming and collapsing whitespace, case preserved).
pub fn neg_scope_matches(rule_scope: Option<&str>, student_value: &str) -> bool {
    let norm = |s: &str| s.split_whitespace().collect::<Vec<_>>().join(" ");
    match rule_scope.map(norm).filter(|s| !s.is_empty()) {
        None => true,
        Some(scope) => scope == norm(student_value),
    }
}

#[cfg(test)]
mod neg_scope_tests {
    use super::neg_scope_matches;

    #[test]
    fn unscoped_side_applies_to_everyone() {
        assert!(neg_scope_matches(None, "Psychology"));
        assert!(neg_scope_matches(Some(""), "Psychology"));
        assert!(neg_scope_matches(Some("   "), ""));
        assert!(neg_scope_matches(None, ""));
    }

    #[test]
    fn scoped_side_needs_the_exact_name() {
        assert!(neg_scope_matches(Some("Psychology"), "Psychology"));
        assert!(neg_scope_matches(Some(" Psychology "), "Psychology  "));
        assert!(!neg_scope_matches(Some("Psychology"), "Music"));
        assert!(!neg_scope_matches(Some("Psychology"), ""));
        assert!(!neg_scope_matches(Some("Psychology"), "psychology"));
        assert!(!neg_scope_matches(Some("Psych"), "Psychology"));
    }
}

