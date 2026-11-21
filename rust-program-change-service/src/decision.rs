#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RuleType {
    AnyN,
    All,
    PercentAtLeast,
    PercentMoreThan,
}

impl RuleType {
    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "ANY_N" => Some(Self::AnyN),
            "ALL" => Some(Self::All),
            "PERCENT_AT_LEAST" => Some(Self::PercentAtLeast),
            "PERCENT_MORE_THAN" => Some(Self::PercentMoreThan),
            _ => None,
        }
    }
    pub fn as_str(self) -> &'static str {
        match self {
            Self::AnyN => "ANY_N",
            Self::All => "ALL",
            Self::PercentAtLeast => "PERCENT_AT_LEAST",
            Self::PercentMoreThan => "PERCENT_MORE_THAN",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StepOutcome {
    Passed,
    Failed,
    Pending,
}

/// Number of approvals needed. `pool_size` must be >= 1 (callers reject empty pools before calling).
pub fn required_approvals(
    rule: RuleType,
    pool_size: u32,
    required_count: Option<u32>,
    percent: Option<u32>,
) -> u32 {
    let raw = match rule {
        RuleType::AnyN => required_count.unwrap_or(1).min(pool_size),
        RuleType::All => pool_size,
        RuleType::PercentAtLeast => (pool_size * percent.unwrap_or(100) + 99) / 100,
        RuleType::PercentMoreThan => (pool_size * percent.unwrap_or(100) / 100 + 1).min(pool_size),
    };
    raw.max(1)
}

pub fn evaluate_step(
    pool_size: u32,
    required: u32,
    approvals: u32,
    rejections: u32,
) -> StepOutcome {
    if approvals >= required {
        StepOutcome::Passed
    } else if pool_size.saturating_sub(rejections) < required {
        StepOutcome::Failed
    } else {
        StepOutcome::Pending
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn required_counts() {
        assert_eq!(required_approvals(RuleType::AnyN, 10, Some(3), None), 3);
        assert_eq!(required_approvals(RuleType::AnyN, 2, Some(5), None), 2);
        assert_eq!(required_approvals(RuleType::All, 7, None, None), 7);
        assert_eq!(
            required_approvals(RuleType::PercentAtLeast, 10, None, Some(50)),
            5
        );
        assert_eq!(
            required_approvals(RuleType::PercentMoreThan, 10, None, Some(50)),
            6
        );
        assert_eq!(
            required_approvals(RuleType::PercentMoreThan, 1, None, Some(100)),
            1
        );
        assert_eq!(
            required_approvals(RuleType::PercentAtLeast, 3, None, Some(1)),
            1
        );
    }

    #[test]
    fn evaluate_pending_pass_fail() {
        assert_eq!(evaluate_step(10, 5, 4, 0), StepOutcome::Pending);
        assert_eq!(evaluate_step(10, 5, 5, 0), StepOutcome::Passed);
        assert_eq!(evaluate_step(10, 5, 0, 5), StepOutcome::Pending);
        assert_eq!(evaluate_step(10, 5, 0, 6), StepOutcome::Failed);
        assert_eq!(evaluate_step(1, 1, 0, 1), StepOutcome::Failed);
        assert_eq!(evaluate_step(1, 1, 1, 0), StepOutcome::Passed);
    }

    #[test]
    fn rule_type_round_trip() {
        for s in ["ANY_N", "ALL", "PERCENT_AT_LEAST", "PERCENT_MORE_THAN"] {
            assert_eq!(RuleType::parse(s).map(RuleType::as_str), Some(s));
        }
        assert!(RuleType::parse("nope").is_none());
    }
}
