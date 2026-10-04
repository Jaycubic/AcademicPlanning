// rust-planning-service/tests/sectioning_props.rs
// Golden vector verification and exhaustive property tests for the sectioning engine.

use rust_planning_service::engine::sectioning::{plan_sizes, PlanInput, Strategy};
use serde::Deserialize;

#[derive(Debug, Deserialize)]
struct GoldenVector {
    n: u32,
    cap: u32,
    ratio_pct: u32,
    strategy: String,
    expect: Vec<u32>,
}

#[test]
fn test_golden_vectors() {
    let raw = include_str!("fixtures/sectioning_vectors.json");
    let vectors: Vec<GoldenVector> = serde_json::from_str(raw).expect("valid golden vectors json");

    for v in vectors {
        let strategy = match v.strategy.as_str() {
            "FILL_THEN_REBALANCE" | "FillThenRebalance" | "FILL" => Strategy::FillThenRebalance,
            "EVEN" | "Even" => Strategy::Even,
            other => panic!("Unknown strategy: {}", other),
        };

        let input = PlanInput {
            enrolled: v.n,
            cap: v.cap,
            min_tail_hundredths: v.ratio_pct,
            strategy,
        };

        let result = plan_sizes(&input).expect("plan_sizes should succeed for valid cap");
        assert_eq!(
            result, v.expect,
            "Failed golden vector: n={}, cap={}, ratio={}, strategy={:?}",
            v.n, v.cap, v.ratio_pct, strategy
        );
    }
}

#[test]
fn test_sectioning_properties_exhaustive() {
    let caps = [5, 10, 25, 30, 40, 50, 60, 75];
    let ratios = [50, 75, 100];
    let strategies = [Strategy::FillThenRebalance, Strategy::Even];

    for &cap in &caps {
        for &ratio in &ratios {
            for &strategy in &strategies {
                for n in 0..=2000 {
                    let input = PlanInput {
                        enrolled: n,
                        cap,
                        min_tail_hundredths: ratio,
                        strategy,
                    };

                    let sizes = plan_sizes(&input)
                        .unwrap_or_else(|e| panic!("Error on n={}, cap={}: {}", n, cap, e));

                    // (a) Sum of sizes must equal enrolled n
                    let sum: u32 = sizes.iter().sum();
                    assert_eq!(
                        sum, n,
                        "Sum mismatch for n={}, cap={}, ratio={}, strategy={:?}",
                        n, cap, ratio, strategy
                    );

                    if n == 0 {
                        assert!(
                            sizes.is_empty(),
                            "Expected empty sections for n=0, got {:?}",
                            sizes
                        );
                        continue;
                    }

                    // (b) Every size >= 1 and <= cap
                    for &s in &sizes {
                        assert!(
                            s >= 1 && s <= cap,
                            "Size {} out of bounds [1, {}] for n={}, strategy={:?}",
                            s, cap, n, strategy
                        );
                    }

                    // (c) Sizes non-increasing
                    for idx in 0..sizes.len().saturating_sub(1) {
                        assert!(
                            sizes[idx] >= sizes[idx + 1],
                            "Sizes not non-increasing: {:?} for n={}, cap={}",
                            sizes, n, cap
                        );
                    }

                    // (d) Section count <= ceil(n / cap) + 1
                    let max_sections = (n + cap - 1) / cap + 1;
                    assert!(
                        sizes.len() as u32 <= max_sections,
                        "Section count {} exceeded max {} for n={}, cap={}",
                        sizes.len(), max_sections, n, cap
                    );
                }
            }
        }
    }
}

#[test]
fn test_zero_capacity_error() {
    let input = PlanInput {
        enrolled: 10,
        cap: 0,
        min_tail_hundredths: 75,
        strategy: Strategy::FillThenRebalance,
    };
    assert!(plan_sizes(&input).is_err());
}
