// rust-planning-service/src/engine/capacity.rs
// Capacity precedence resolver matching Phase 1 §5.4 and capacityResolver.js.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum CapacitySource {
    #[serde(rename = "POLICY_BATCH_COURSE")]
    PolicyBatchCourse,
    #[serde(rename = "POLICY_COURSE")]
    PolicyCourse,
    #[serde(rename = "POLICY_AREA")]
    PolicyArea,
    #[serde(rename = "ANNEXURE")]
    Annexure,
    #[serde(rename = "CYCLE_DEFAULT")]
    CycleDefault,
}

impl CapacitySource {
    pub fn as_str(&self) -> &'static str {
        match self {
            CapacitySource::PolicyBatchCourse => "POLICY_BATCH_COURSE",
            CapacitySource::PolicyCourse => "POLICY_COURSE",
            CapacitySource::PolicyArea => "POLICY_AREA",
            CapacitySource::Annexure => "ANNEXURE",
            CapacitySource::CycleDefault => "CYCLE_DEFAULT",
        }
    }
}

use crate::engine::sectioning::Strategy;

#[derive(Debug, Clone)]
pub struct PolicyRow {
    pub batch: Option<String>,
    pub course_code: Option<String>,
    pub area: Option<String>,
    pub capacity: Option<i32>,
    pub balance: Option<Strategy>,
}

#[derive(Debug, Clone)]
pub struct OfferingScope<'a> {
    pub batch: &'a str,
    pub course_code: &'a str,
    pub area: Option<&'a str>,
}

/// Resolves capacity for an offering according to established precedence:
/// 1. Policy (batch + course_code)
/// 2. Policy (course_code only)
/// 3. Policy (area only)
/// 4. Annexure capacity (> 0)
/// 5. Cycle default (fallback 40)
pub fn resolve(
    cycle_default: i32,
    policies: &[PolicyRow],
    offering: &OfferingScope,
    annexure_cap: Option<i32>,
) -> (u32, CapacitySource, Option<Strategy>) {
    let batch = offering.batch.trim();
    let course_code = offering.course_code.trim();
    let area_norm = offering
        .area
        .map(|a| a.trim().to_lowercase())
        .unwrap_or_default();

    // 1. Policy: batch + course_code
    if !batch.is_empty() && !course_code.is_empty() {
        for p in policies {
            let p_batch = p.batch.as_deref().unwrap_or("").trim();
            let p_code = p.course_code.as_deref().unwrap_or("").trim();
            if let Some(cap) = p.capacity {
                if cap > 0
                    && p_batch.eq_ignore_ascii_case(batch)
                    && p_code.eq_ignore_ascii_case(course_code)
                {
                    return (cap as u32, CapacitySource::PolicyBatchCourse, p.balance);
                }
            }
        }
    }

    // 2. Policy: course_code only
    if !course_code.is_empty() {
        for p in policies {
            let p_batch = p.batch.as_deref().unwrap_or("").trim();
            let p_code = p.course_code.as_deref().unwrap_or("").trim();
            if let Some(cap) = p.capacity {
                if cap > 0 && p_batch.is_empty() && p_code.eq_ignore_ascii_case(course_code) {
                    return (cap as u32, CapacitySource::PolicyCourse, p.balance);
                }
            }
        }
    }

    // 3. Policy: area only
    if !area_norm.is_empty() {
        for p in policies {
            let p_batch = p.batch.as_deref().unwrap_or("").trim();
            let p_code = p.course_code.as_deref().unwrap_or("").trim();
            let p_area = p
                .area
                .as_deref()
                .unwrap_or("")
                .trim()
                .to_lowercase();
            if let Some(cap) = p.capacity {
                if cap > 0 && p_batch.is_empty() && p_code.is_empty() && p_area == area_norm {
                    return (cap as u32, CapacitySource::PolicyArea, p.balance);
                }
            }
        }
    }

    // 4. Annexure capacity > 0
    if let Some(ac) = annexure_cap {
        if ac > 0 {
            return (ac as u32, CapacitySource::Annexure, None);
        }
    }

    // 5. Cycle default (fallback 40)
    let fallback = if cycle_default > 0 {
        cycle_default as u32
    } else {
        40
    };
    (fallback, CapacitySource::CycleDefault, None)
}
