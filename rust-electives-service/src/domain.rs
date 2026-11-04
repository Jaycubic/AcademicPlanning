use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(not(test), allow(dead_code))]
pub enum CourseDecision {
    Active,
    Dropped,
    Missing,
    LegacyOther,
}

#[cfg_attr(not(test), allow(dead_code))]
pub fn option_is_available(
    alloc_class: &str,
    allocation_status: &str,
    decision: CourseDecision,
    credits_valid: bool,
) -> bool {
    alloc_class == "ELECTIVE"
        && allocation_status == "ELIGIBLE"
        && decision == CourseDecision::Active
        && credits_valid
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(not(test), allow(dead_code))]
pub struct CreditSummary {
    pub base_credits: f64,
    pub eligible_elective_credits: f64,
    pub selected_elective_credits: f64,
    pub projected_total_credits: f64,
    pub minimum_target_credits: f64,
    pub maximum_target_credits: f64,
}

#[cfg_attr(not(test), allow(dead_code))]
pub fn calculate_credit_summary(
    base_credits: f64,
    eligible_credits: &[f64],
    selected_credits: &[f64],
    minimum_target: f64,
    maximum_target: f64,
) -> Option<CreditSummary> {
    if [base_credits, minimum_target, maximum_target]
        .iter()
        .chain(eligible_credits)
        .chain(selected_credits)
        .any(|value| !value.is_finite() || *value < 0.0)
        || maximum_target < minimum_target
    {
        return None;
    }
    let eligible_total = eligible_credits.iter().sum::<f64>();
    let selected_total = selected_credits.iter().sum::<f64>();
    let total = base_credits + selected_total;
    if !eligible_total.is_finite() || !selected_total.is_finite() || !total.is_finite() {
        return None;
    }
    Some(CreditSummary {
        base_credits,
        eligible_elective_credits: eligible_total,
        selected_elective_credits: selected_total,
        projected_total_credits: total,
        minimum_target_credits: minimum_target,
        maximum_target_credits: maximum_target,
    })
}

pub fn validate_selection_set(
    course_codes: &[String],
    max_count: Option<usize>,
    projected_credits: f64,
    minimum_target: f64,
    maximum_target: f64,
) -> Result<(), &'static str> {
    let mut normalized = HashSet::with_capacity(course_codes.len());
    if course_codes
        .iter()
        .any(|code| !normalized.insert(code.trim().to_ascii_uppercase()))
    {
        return Err("Selection contains duplicate courses");
    }
    if max_count.is_some_and(|max| course_codes.len() > max) {
        return Err("Selection exceeds the configured course limit");
    }
    if projected_credits + f64::EPSILON < minimum_target {
        return Err("Selection does not meet the minimum credit target");
    }
    if projected_credits - f64::EPSILON > maximum_target {
        return Err("Selection exceeds the maximum credit target");
    }
    Ok(())
}

pub fn cycle_is_open(
    published: bool,
    opens_at: DateTime<Utc>,
    closes_at: DateTime<Utc>,
    now: DateTime<Utc>,
) -> bool {
    published && opens_at <= now && now < closes_at
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    #[test]
    fn only_eligible_electives_with_explicit_active_decision_are_available() {
        assert!(option_is_available(
            "ELECTIVE",
            "ELIGIBLE",
            CourseDecision::Active,
            true
        ));
        for (class, status, decision, credits_valid) in [
            ("CORE", "ELIGIBLE", CourseDecision::Active, true),
            ("ELECTIVE", "SELECTED", CourseDecision::Active, true),
            ("ELECTIVE", "ELIGIBLE", CourseDecision::Dropped, true),
            ("ELECTIVE", "ELIGIBLE", CourseDecision::Missing, true),
            ("ELECTIVE", "ELIGIBLE", CourseDecision::LegacyOther, true),
            ("ELECTIVE", "ELIGIBLE", CourseDecision::Active, false),
        ] {
            assert!(!option_is_available(class, status, decision, credits_valid));
        }
    }

    #[test]
    fn credit_math_counts_selected_options_not_the_entire_available_pool() {
        let summary =
            calculate_credit_summary(12.0, &[3.0, 4.0, 2.0], &[4.0], 18.0, 21.0)
                .expect("valid values");
        assert_eq!(summary.eligible_elective_credits, 9.0);
        assert_eq!(summary.selected_elective_credits, 4.0);
        assert_eq!(summary.projected_total_credits, 16.0);
        assert_eq!(summary.maximum_target_credits, 21.0);
        assert!(calculate_credit_summary(12.0, &[f64::NAN], &[], 18.0, 21.0).is_none());
    }

    #[test]
    fn selection_is_unique_case_insensitively_and_obeys_limits() {
        assert_eq!(
            validate_selection_set(&["CS101".into(), "cs101".into()], None, 18.0, 18.0, 21.0),
            Err("Selection contains duplicate courses")
        );
        assert_eq!(
            validate_selection_set(&["CS101".into()], Some(0), 18.0, 18.0, 21.0),
            Err("Selection exceeds the configured course limit")
        );
        assert_eq!(
            validate_selection_set(&["CS101".into()], None, 22.0, 18.0, 21.0),
            Err("Selection exceeds the maximum credit target")
        );
        assert_eq!(
            validate_selection_set(&["CS101".into()], None, 17.0, 18.0, 21.0),
            Err("Selection does not meet the minimum credit target")
        );
    }

    #[test]
    fn cycle_window_is_half_open_and_requires_publication() {
        let open = Utc.with_ymd_and_hms(2026, 10, 27, 8, 0, 0).unwrap();
        let close = Utc.with_ymd_and_hms(2026, 10, 27, 9, 0, 0).unwrap();
        assert!(!cycle_is_open(false, open, close, open));
        assert!(cycle_is_open(true, open, close, open));
        assert!(!cycle_is_open(true, open, close, close));
    }
}
