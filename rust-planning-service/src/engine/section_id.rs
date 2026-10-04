// rust-planning-service/src/engine/section_id.rs
// Rule resolution and canonical section ID construction matching sectionIdBuilder.js.

use regex::Regex;
use serde::{Deserialize, Serialize};

use super::semester::ParsedSemester;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum NumberMode {
    #[serde(rename = "FROM_SEMESTER")]
    FromSemester,
    #[serde(rename = "FIXED")]
    Fixed,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Rule {
    pub id: Option<i32>,
    pub priority: i32,
    pub batch_regex: String,
    pub unit_regex: String,
    pub program_prefix: String,
    pub unit_token: String,
    pub number_mode: NumberMode,
    pub fixed_number: Option<i32>,
    pub enabled: bool,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SingleSuffix {
    None,
    A,
}

impl Default for SingleSuffix {
    fn default() -> Self {
        SingleSuffix::None
    }
}

pub struct CompiledRule {
    pub rule: Rule,
    pub batch_re: Regex,
    pub unit_re: Regex,
}

impl CompiledRule {
    pub fn compile(rule: Rule) -> Result<Self, regex::Error> {
        let batch_re = Regex::new(&rule.batch_regex)?;
        let unit_pattern = if rule.unit_regex.trim().is_empty() {
            ".*"
        } else {
            &rule.unit_regex
        };
        let unit_re = Regex::new(unit_pattern)?;
        Ok(Self {
            rule,
            batch_re,
            unit_re,
        })
    }

    pub fn compile_all(mut rules: Vec<Rule>) -> Vec<CompiledRule> {
        // Filter enabled only and sort by priority ascending
        rules.retain(|r| r.enabled);
        rules.sort_by_key(|r| r.priority);

        let mut compiled = Vec::new();
        for r in rules {
            match Self::compile(r) {
                Ok(cr) => compiled.push(cr),
                Err(err) => {
                    tracing::warn!("Skipping invalid regex in rule: {}", err);
                }
            }
        }
        compiled
    }
}

/// Resolves the matching section ID rule for a cohort batch and parsed semester.
pub fn resolve_rule<'a>(
    compiled_rules: &'a [CompiledRule],
    batch: &str,
    parsed: &ParsedSemester,
) -> Option<&'a Rule> {
    let unit_str = parsed.unit.map(|u| u.as_str()).unwrap_or("");
    for cr in compiled_rules {
        if cr.batch_re.is_match(batch) && cr.unit_re.is_match(unit_str) {
            return Some(&cr.rule);
        }
    }
    None
}

/// Builds the canonical section ID from a rule, parsed semester, and letter(s).
pub fn build(
    rule: Option<&Rule>,
    parsed: &ParsedSemester,
    letters: Option<&str>,
    total_sections: usize,
    single_suffix: SingleSuffix,
) -> Option<String> {
    let rule = rule?;

    let number = match rule.number_mode {
        NumberMode::Fixed => rule.fixed_number?,
        NumberMode::FromSemester => parsed.no? as i32,
    };

    let base = format!("{}{}{}", rule.program_prefix, rule.unit_token, number);

    if total_sections == 1 && single_suffix == SingleSuffix::None {
        return Some(base);
    }

    Some(format!("{}{}", base, letters.unwrap_or("")))
}
