// rust-planning-service/src/engine/split.rs
// Pure engine module for flexible sectioning split plans.
// Normative according to Phase 14 §2.

use serde::{Deserialize, Serialize};
use thiserror::Error;
use crate::engine::sectioning::{plan_sizes, PlanInput, Strategy};

#[derive(Debug, Error, PartialEq, Eq)]
pub enum SplitError {
    #[error("CUSTOM split sum does not match N")]
    Stale,
    #[error("Invalid split configuration: {0}")]
    Invalid(String),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "mode")]
pub enum SplitPlan {
    #[serde(rename = "TARGET_SIZE")]
    TargetSize {
        size: u32,
        #[serde(default)]
        balance: Option<Strategy>,
        #[serde(default)]
        headroom: Option<u32>,
    },
    #[serde(rename = "SECTION_COUNT")]
    SectionCount {
        count: u32,
        #[serde(default)]
        headroom: Option<u32>,
    },
    #[serde(rename = "CUSTOM")]
    Custom {
        sizes: Vec<u32>,
        #[serde(default)]
        headroom: Option<u32>,
    },
}

impl SplitPlan {
    pub fn headroom(&self) -> u32 {
        match self {
            SplitPlan::TargetSize { headroom, .. } => headroom.unwrap_or(0),
            SplitPlan::SectionCount { headroom, .. } => headroom.unwrap_or(0),
            SplitPlan::Custom { headroom, .. } => headroom.unwrap_or(0),
        }
    }
}

/// Distributes N students across k sections as equally as possible.
/// Requires 1 <= k <= N (or returns empty vec if N == 0).
pub fn even_sizes(n: u32, k: u32) -> Result<Vec<u32>, SplitError> {
    if n == 0 {
        return Ok(vec![]);
    }
    if k < 1 || k > n {
        return Err(SplitError::Invalid(format!(
            "k must be between 1 and n (got k={}, n={})",
            k, n
        )));
    }

    let base = n / k;
    let extra = n % k;

    let mut res = Vec::with_capacity(k as usize);
    for idx in 0..k {
        if idx < extra {
            res.push(base + 1);
        } else {
            res.push(base);
        }
    }
    Ok(res)
}

/// Computes section sizes for a given SplitPlan and enrolled student count N.
pub fn sizes_for(plan: &SplitPlan, n: u32, min_tail_pct: u32) -> Result<Vec<u32>, SplitError> {
    match plan {
        SplitPlan::TargetSize { size, balance, .. } => {
            if n == 0 {
                return Ok(vec![]);
            }
            if *size == 0 {
                return Err(SplitError::Invalid("size must be greater than 0".to_string()));
            }

            let strategy = balance.unwrap_or(Strategy::Even);
            match strategy {
                Strategy::FillThenRebalance => {
                    let input = PlanInput {
                        enrolled: n,
                        cap: *size,
                        min_tail_hundredths: min_tail_pct,
                        strategy: Strategy::FillThenRebalance,
                    };
                    plan_sizes(&input).map_err(SplitError::Invalid)
                }
                Strategy::Even => {
                    let k = (n + size - 1) / size;
                    even_sizes(n, k)
                }
            }
        }
        SplitPlan::SectionCount { count, .. } => {
            if n == 0 {
                return Ok(vec![]);
            }
            if *count < 1 || *count > n {
                return Err(SplitError::Invalid(format!(
                    "count must be between 1 and n (got count={}, n={})",
                    count, n
                )));
            }
            even_sizes(n, *count)
        }
        SplitPlan::Custom { sizes, .. } => {
            let sum: u32 = sizes.iter().sum();
            let all_valid = !sizes.is_empty() && sizes.iter().all(|&s| s >= 1);
            if !all_valid || sum != n {
                return Err(SplitError::Stale);
            }
            Ok(sizes.clone())
        }
    }
}

/// Bounds [k_min, k_max] for section count sliders.
pub fn k_bounds(n: u32, min_size: u32, max_size: u32) -> (u32, u32) {
    if n == 0 {
        return (0, 0);
    }
    if n < min_size {
        return (1, 1);
    }

    let k_min = (n + max_size - 1) / max_size;
    let k_max = k_min.max(n / min_size);
    (k_min, k_max)
}

/// Moves divider i by d within [min_size] boundaries.
/// i is 1-based divider between section i and section i+1.
pub fn move_divider(sizes: &[u32], i: usize, d: i32, min_size: u32) -> Vec<u32> {
    if i < 1 || i >= sizes.len() {
        return sizes.to_vec();
    }

    let s1 = sizes[i - 1] as i32;
    let s2 = sizes[i] as i32;
    let min_s = min_size as i32;

    let min_d = min_s - s1;
    let max_d = s2 - min_s;

    let clamped_d = d.clamp(min_d, max_d);

    let mut next = sizes.to_vec();
    next[i - 1] = (s1 + clamped_d) as u32;
    next[i] = (s2 - clamped_d) as u32;

    next
}

/// Descriptive statistics for a section size distribution.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SplitStats {
    pub count: u32,
    pub min: u32,
    pub max: u32,
    pub spread: u32,
    pub avg: f64,
    pub seats: u32,
    pub utilisation: f64,
    pub empty_seats: u32,
}

pub fn compute_stats(sizes: &[u32], headroom: u32) -> SplitStats {
    let count = sizes.len() as u32;
    if count == 0 {
        return SplitStats {
            count: 0,
            min: 0,
            max: 0,
            spread: 0,
            avg: 0.0,
            seats: 0,
            utilisation: 1.0,
            empty_seats: 0,
        };
    }

    let n: u32 = sizes.iter().sum();
    let min = *sizes.iter().min().unwrap_or(&0);
    let max = *sizes.iter().max().unwrap_or(&0);
    let spread = max - min;
    let avg = ((n as f64 / count as f64) * 10.0).round() / 10.0;
    let seats = n + count * headroom;
    let utilisation = if seats > 0 {
        ((n as f64 / seats as f64) * 1000.0).round() / 1000.0
    } else {
        1.0
    };
    let empty_seats = seats - n;

    SplitStats {
        count,
        min,
        max,
        spread,
        avg,
        seats,
        utilisation,
        empty_seats,
    }
}
