// rust-planning-service/src/engine/sectioning.rs
// Pure section sizing calculation with integer-only arithmetic.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
pub enum Strategy {
    #[default]
    #[serde(rename = "FILL_THEN_REBALANCE", alias = "FillThenRebalance", alias = "FILL")]
    FillThenRebalance,
    #[serde(rename = "EVEN", alias = "Even")]
    Even,
}

#[derive(Debug, Clone)]
pub struct PlanInput {
    pub enrolled: u32,
    pub cap: u32,
    pub min_tail_hundredths: u32, // 0..=100
    pub strategy: Strategy,
}

/// Computes planned section sizes for a given enrolled student count and section capacity.
/// Uses integer arithmetic exclusively.
pub fn plan_sizes(i: &PlanInput) -> Result<Vec<u32>, String> {
    if i.cap == 0 {
        return Err("cap must be greater than 0".to_string());
    }
    if i.enrolled == 0 {
        return Ok(vec![]);
    }

    match i.strategy {
        Strategy::FillThenRebalance => {
            let q = i.enrolled / i.cap;
            let r = i.enrolled % i.cap;

            if q == 0 {
                // Enrollment smaller than one full section (e.g. 3 or 5 students)
                return Ok(vec![i.enrolled]);
            }

            if r == 0 {
                return Ok(vec![i.cap; q as usize]);
            }

            // Integer ceiling division for min_tail: ceil(min_tail_hundredths * cap / 100)
            let min_tail = (i.min_tail_hundredths * i.cap + 99) / 100;

            if r >= min_tail {
                let mut res = vec![i.cap; q as usize];
                res.push(r);
                Ok(res)
            } else {
                // Rebalance last full section + remainder across two sections: split2(cap + r)
                let mut res = vec![i.cap; (q - 1) as usize];
                let t = i.cap + r;
                let hi = (t + 1) / 2; // ceil(t / 2)
                let lo = t / 2;       // floor(t / 2)
                res.push(hi);
                res.push(lo);
                Ok(res)
            }
        }
        Strategy::Even => {
            // k = ceil(enrolled / cap)
            let k = (i.enrolled + i.cap - 1) / i.cap;
            if k == 0 {
                return Ok(vec![]);
            }

            let base = i.enrolled / k;
            let extra = i.enrolled % k;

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
    }
}
