// rust-planning-service/tests/golden_sectioning.rs
// Golden tests for the stateless sectioning engine.
// Tests the FillThenRebalance strategy with known inputs and expected outputs.

use rust_planning_service::contract::{
    SectioningDefaults, SectioningOfferingInput, SectioningPlanRequest, SectioningStrategy,
};
use rust_planning_service::engine::plan::compute_plan;

#[test]
fn test_300_demand_40_capacity_075_tail_ratio() {
    // Golden test: 300 students, 40 capacity, 0.75 tail ratio
    // Expected: 40,40,40,40,40,40,30,30 (8 sections)
    // Not: 40,40,40,40,40,40,40,20 (rebalance would give different result)
    
    let request = SectioningPlanRequest {
        version: "1".to_string(),
        defaults: SectioningDefaults {
            strategy: SectioningStrategy::FillThenRebalance,
            min_tail_ratio: 0.75,
        },
        letter_sets: vec![],
        offerings: vec![SectioningOfferingInput {
            key: "TEST|Sem-1|TEST101".to_string(),
            batch: "TEST2026".to_string(),
            semester: "Sem-1".to_string(),
            course_code: "TEST101".to_string(),
            demand_count: 300,
            capacity: 40,
            section_prefix: "UGSEM1".to_string(),
        }],
    };

    let result = compute_plan(&request).unwrap();
    
    assert_eq!(result.offerings.len(), 1);
    let sections = &result.offerings[0].sections;
    
    // Should have 8 sections
    assert_eq!(sections.len(), 8);
    
    // Check capacities
    let capacities: Vec<i32> = sections.iter().map(|s| s.capacity).collect();
    assert_eq!(capacities, vec![40, 40, 40, 40, 40, 40, 30, 30]);
    
    // Check enrolled (should match capacities for this strategy)
    let enrolled: Vec<i32> = sections.iter().map(|s| s.enrolled).collect();
    assert_eq!(enrolled, vec![40, 40, 40, 40, 40, 40, 30, 30]);
    
    // Check total enrolled matches demand
    let total_enrolled: i32 = sections.iter().map(|s| s.enrolled).sum();
    assert_eq!(total_enrolled, 300);
}

#[test]
fn test_20_demand_40_capacity_075_tail_ratio() {
    // Small demand less than capacity: should produce single section with enrolled=20
    
    let request = SectioningPlanRequest {
        version: "1".to_string(),
        defaults: SectioningDefaults {
            strategy: SectioningStrategy::FillThenRebalance,
            min_tail_ratio: 0.75,
        },
        letter_sets: vec![],
        offerings: vec![SectioningOfferingInput {
            key: "TEST|Sem-1|TEST101".to_string(),
            batch: "TEST2026".to_string(),
            semester: "Sem-1".to_string(),
            course_code: "TEST101".to_string(),
            demand_count: 20,
            capacity: 40,
            section_prefix: "UGSEM1".to_string(),
        }],
    };

    let result = compute_plan(&request).unwrap();
    
    assert_eq!(result.offerings.len(), 1);
    let sections = &result.offerings[0].sections;
    
    assert_eq!(sections.len(), 1);
    assert_eq!(sections[0].capacity, 40);
    assert_eq!(sections[0].enrolled, 20);
}

#[test]
fn test_40_demand_40_capacity() {
    // Exact match: should produce single section
    
    let request = SectioningPlanRequest {
        version: "1".to_string(),
        defaults: SectioningDefaults {
            strategy: SectioningStrategy::FillThenRebalance,
            min_tail_ratio: 0.75,
        },
        letter_sets: vec![],
        offerings: vec![SectioningOfferingInput {
            key: "TEST|Sem-1|TEST101".to_string(),
            batch: "TEST2026".to_string(),
            semester: "Sem-1".to_string(),
            course_code: "TEST101".to_string(),
            demand_count: 40,
            capacity: 40,
            section_prefix: "UGSEM1".to_string(),
        }],
    };

    let result = compute_plan(&request).unwrap();
    
    assert_eq!(result.offerings.len(), 1);
    let sections = &result.offerings[0].sections;
    
    assert_eq!(sections.len(), 1);
    assert_eq!(sections[0].capacity, 40);
    assert_eq!(sections[0].enrolled, 40);
}

#[test]
fn test_41_demand_40_capacity() {
    // One over capacity: rebalance behavior depends on strategy
    // With FillThenRebalance: should rebalance to 21,20 or similar
    
    let request = SectioningPlanRequest {
        version: "1".to_string(),
        defaults: SectioningDefaults {
            strategy: SectioningStrategy::FillThenRebalance,
            min_tail_ratio: 0.75,
        },
        letter_sets: vec![],
        offerings: vec![SectioningOfferingInput {
            key: "TEST|Sem-1|TEST101".to_string(),
            batch: "TEST2026".to_string(),
            semester: "Sem-1".to_string(),
            course_code: "TEST101".to_string(),
            demand_count: 41,
            capacity: 40,
            section_prefix: "UGSEM1".to_string(),
        }],
    };

    let result = compute_plan(&request).unwrap();
    
    assert_eq!(result.offerings.len(), 1);
    let sections = &result.offerings[0].sections;
    
    // q=1, r=1, min_tail=30, r < min_tail, so rebalance: 41 split as 21,20
    assert_eq!(sections.len(), 2);
    let capacities: Vec<i32> = sections.iter().map(|s| s.capacity).collect();
    let enrolled: Vec<i32> = sections.iter().map(|s| s.enrolled).collect();
    
    // Total should be 41
    let total_enrolled: i32 = sections.iter().map(|s| s.enrolled).sum();
    assert_eq!(total_enrolled, 41);
}

#[test]
fn test_80_demand_40_capacity() {
    // Exactly 2x capacity: should produce 2 full sections
    
    let request = SectioningPlanRequest {
        version: "1".to_string(),
        defaults: SectioningDefaults {
            strategy: SectioningStrategy::FillThenRebalance,
            min_tail_ratio: 0.75,
        },
        letter_sets: vec![],
        offerings: vec![SectioningOfferingInput {
            key: "TEST|Sem-1|TEST101".to_string(),
            batch: "TEST2026".to_string(),
            semester: "Sem-1".to_string(),
            course_code: "TEST101".to_string(),
            demand_count: 80,
            capacity: 40,
            section_prefix: "UGSEM1".to_string(),
        }],
    };

    let result = compute_plan(&request).unwrap();
    
    assert_eq!(result.offerings.len(), 1);
    let sections = &result.offerings[0].sections;
    
    assert_eq!(sections.len(), 2);
    assert_eq!(sections[0].capacity, 40);
    assert_eq!(sections[0].enrolled, 40);
    assert_eq!(sections[1].capacity, 40);
    assert_eq!(sections[1].enrolled, 40);
}

#[test]
fn test_120_demand_40_capacity() {
    // Exactly 3x capacity: should produce 3 full sections
    
    let request = SectioningPlanRequest {
        version: "1".to_string(),
        defaults: SectioningDefaults {
            strategy: SectioningStrategy::FillThenRebalance,
            min_tail_ratio: 0.75,
        },
        letter_sets: vec![],
        offerings: vec![SectioningOfferingInput {
            key: "TEST|Sem-1|TEST101".to_string(),
            batch: "TEST2026".to_string(),
            semester: "Sem-1".to_string(),
            course_code: "TEST101".to_string(),
            demand_count: 120,
            capacity: 40,
            section_prefix: "UGSEM1".to_string(),
        }],
    };

    let result = compute_plan(&request).unwrap();
    
    assert_eq!(result.offerings.len(), 1);
    let sections = &result.offerings[0].sections;
    
    assert_eq!(sections.len(), 3);
    for section in sections {
        assert_eq!(section.capacity, 40);
        assert_eq!(section.enrolled, 40);
    }
}

#[test]
fn test_5_demand_150_capacity() {
    // Very small demand with large capacity: single section
    
    let request = SectioningPlanRequest {
        version: "1".to_string(),
        defaults: SectioningDefaults {
            strategy: SectioningStrategy::FillThenRebalance,
            min_tail_ratio: 0.75,
        },
        letter_sets: vec![],
        offerings: vec![SectioningOfferingInput {
            key: "TEST|Sem-1|TEST101".to_string(),
            batch: "TEST2026".to_string(),
            semester: "Sem-1".to_string(),
            course_code: "TEST101".to_string(),
            demand_count: 5,
            capacity: 150,
            section_prefix: "UGSEM1".to_string(),
        }],
    };

    let result = compute_plan(&request).unwrap();
    
    assert_eq!(result.offerings.len(), 1);
    let sections = &result.offerings[0].sections;
    
    assert_eq!(sections.len(), 1);
    assert_eq!(sections[0].capacity, 150);
    assert_eq!(sections[0].enrolled, 5);
}

#[test]
fn test_zero_demand_returns_no_sections() {
    // Zero demand should return zero sections
    
    let request = SectioningPlanRequest {
        version: "1".to_string(),
        defaults: SectioningDefaults {
            strategy: SectioningStrategy::FillThenRebalance,
            min_tail_ratio: 0.75,
        },
        letter_sets: vec![],
        offerings: vec![SectioningOfferingInput {
            key: "TEST|Sem-1|TEST101".to_string(),
            batch: "TEST2026".to_string(),
            semester: "Sem-1".to_string(),
            course_code: "TEST101".to_string(),
            demand_count: 0,
            capacity: 40,
            section_prefix: "UGSEM1".to_string(),
        }],
    };

    let result = compute_plan(&request).unwrap();
    
    assert_eq!(result.offerings.len(), 1);
    let sections = &result.offerings[0].sections;
    
    assert_eq!(sections.len(), 0);
}

#[test]
fn test_invalid_request_rejects_negative_demand() {
    let request = SectioningPlanRequest {
        version: "1".to_string(),
        defaults: SectioningDefaults {
            strategy: SectioningStrategy::FillThenRebalance,
            min_tail_ratio: 0.75,
        },
        letter_sets: vec![],
        offerings: vec![SectioningOfferingInput {
            key: "TEST|Sem-1|TEST101".to_string(),
            batch: "TEST2026".to_string(),
            semester: "Sem-1".to_string(),
            course_code: "TEST101".to_string(),
            demand_count: -1,
            capacity: 40,
            section_prefix: "UGSEM1".to_string(),
        }],
    };

    let result = compute_plan(&request);
    assert!(result.is_err());
}

#[test]
fn test_invalid_request_rejects_zero_capacity() {
    let request = SectioningPlanRequest {
        version: "1".to_string(),
        defaults: SectioningDefaults {
            strategy: SectioningStrategy::FillThenRebalance,
            min_tail_ratio: 0.75,
        },
        letter_sets: vec![],
        offerings: vec![SectioningOfferingInput {
            key: "TEST|Sem-1|TEST101".to_string(),
            batch: "TEST2026".to_string(),
            semester: "Sem-1".to_string(),
            course_code: "TEST101".to_string(),
            demand_count: 40,
            capacity: 0,
            section_prefix: "UGSEM1".to_string(),
        }],
    };

    let result = compute_plan(&request);
    assert!(result.is_err());
}

#[test]
fn test_invalid_request_rejects_invalid_min_tail_ratio() {
    let request = SectioningPlanRequest {
        version: "1".to_string(),
        defaults: SectioningDefaults {
            strategy: SectioningStrategy::FillThenRebalance,
            min_tail_ratio: 1.5, // Invalid: > 1.0
        },
        letter_sets: vec![],
        offerings: vec![SectioningOfferingInput {
            key: "TEST|Sem-1|TEST101".to_string(),
            batch: "TEST2026".to_string(),
            semester: "Sem-1".to_string(),
            course_code: "TEST101".to_string(),
            demand_count: 40,
            capacity: 40,
            section_prefix: "UGSEM1".to_string(),
        }],
    };

    let result = compute_plan(&request);
    assert!(result.is_err());
}

#[test]
fn test_duplicate_offering_keys_rejected() {
    let request = SectioningPlanRequest {
        version: "1".to_string(),
        defaults: SectioningDefaults {
            strategy: SectioningStrategy::FillThenRebalance,
            min_tail_ratio: 0.75,
        },
        letter_sets: vec![],
        offerings: vec![
            SectioningOfferingInput {
                key: "DUPLICATE".to_string(),
                batch: "TEST2026".to_string(),
                semester: "Sem-1".to_string(),
                course_code: "TEST101".to_string(),
                demand_count: 40,
                capacity: 40,
                section_prefix: "UGSEM1".to_string(),
            },
            SectioningOfferingInput {
                key: "DUPLICATE".to_string(), // Duplicate key
                batch: "TEST2026".to_string(),
                semester: "Sem-1".to_string(),
                course_code: "TEST102".to_string(),
                demand_count: 40,
                capacity: 40,
                section_prefix: "UGSEM1".to_string(),
            },
        ],
    };

    let result = compute_plan(&request);
    assert!(result.is_err());
}
