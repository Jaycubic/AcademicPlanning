// rust-planning-service/src/engine/semester.rs
// Semester parsing and normalization matching Node.js normalizers.js.

use once_cell::sync::Lazy;
use regex::Regex;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Unit {
    SEM,
    TERM,
    SUMMER,
}

impl Unit {
    pub fn as_str(&self) -> &'static str {
        match self {
            Unit::SEM => "SEM",
            Unit::TERM => "TERM",
            Unit::SUMMER => "SUMMER",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ParsedSemester {
    pub label: String,
    pub unit: Option<Unit>,
    pub no: Option<u32>,
    pub range: Option<(u32, u32)>,
}

static RE_SUMMER: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)^\s*summer(?:\s*term)?\s*$").unwrap());
static RE_SEM_RANGE: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)^\s*sem(?:ester)?[\s-]*(\d+)\s*/\s*(\d+)\s*$").unwrap());
static RE_TERM_RANGE: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)^\s*term[\s-]*(\d+)\s*/\s*(\d+)\s*$").unwrap());
static RE_TERM_SINGLE: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)^\s*term[\s-]*(\d+)\s*$").unwrap());
static RE_SEM_SINGLE: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)^\s*sem(?:ester)?[\s-]*(\d+)\s*$").unwrap());

/// Parses raw semester label into structured components.
pub fn parse(raw: Option<&str>) -> ParsedSemester {
    let raw_str = match raw {
        Some(s) => s.trim(),
        None => "",
    };

    if raw_str.is_empty() {
        return ParsedSemester {
            label: String::new(),
            unit: None,
            no: None,
            range: None,
        };
    }

    // Summer Term
    if RE_SUMMER.is_match(raw_str) || raw_str.to_lowercase().contains("summer") {
        return ParsedSemester {
            label: "Summer Term".to_string(),
            unit: Some(Unit::SUMMER),
            no: None,
            range: None,
        };
    }

    // Sem-1/2 or Sem 1/2
    if let Some(caps) = RE_SEM_RANGE.captures(raw_str) {
        if let (Ok(a), Ok(b)) = (caps[1].parse::<u32>(), caps[2].parse::<u32>()) {
            let sep = if raw_str.contains('-') { '-' } else { ' ' };
            return ParsedSemester {
                label: format!("Sem{}{}/{}", sep, a, b),
                unit: Some(Unit::SEM),
                no: None,
                range: Some((a, b)),
            };
        }
    }

    // Term 1/2 or Term-1/2
    if let Some(caps) = RE_TERM_RANGE.captures(raw_str) {
        if let (Ok(a), Ok(b)) = (caps[1].parse::<u32>(), caps[2].parse::<u32>()) {
            return ParsedSemester {
                label: format!("Term {}/{}", a, b),
                unit: Some(Unit::TERM),
                no: None,
                range: Some((a, b)),
            };
        }
    }

    // Term-4 or Term 4 -> label "Term 4"
    if let Some(caps) = RE_TERM_SINGLE.captures(raw_str) {
        if let Ok(no) = caps[1].parse::<u32>() {
            return ParsedSemester {
                label: format!("Term {}", no),
                unit: Some(Unit::TERM),
                no: Some(no),
                range: None,
            };
        }
    }

    // Sem-3 or Sem 3 -> label "Sem-3"
    if let Some(caps) = RE_SEM_SINGLE.captures(raw_str) {
        if let Ok(no) = caps[1].parse::<u32>() {
            return ParsedSemester {
                label: format!("Sem-{}", no),
                unit: Some(Unit::SEM),
                no: Some(no),
                range: None,
            };
        }
    }

    // Fallback: unrecognized format
    ParsedSemester {
        label: raw_str.to_string(),
        unit: None,
        no: None,
        range: None,
    }
}
