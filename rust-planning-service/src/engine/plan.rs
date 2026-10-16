// rust-planning-service/src/engine/plan.rs
// Stateless plan computation engine.
// Receives SectioningPlanRequest, computes section sizes and IDs, returns SectioningPlanResponse.
// No I/O after request parsing.

use crate::contract::{
    SectioningOfferingInput, SectioningOfferingOutput, SectionPlanOutput, SectioningPlanRequest,
    SectioningPlanResponse, SectioningStrategy,
};
use crate::engine::letters::{letter_at, normalize_letters, LetterSource};
use crate::engine::section_id_v2::{build_section_id, validate_section_id};
use crate::engine::sectioning::{plan_sizes, PlanInput};
use crate::errors::PlanningEngineError;

pub fn compute_plan(request: &SectioningPlanRequest) -> Result<SectioningPlanResponse, PlanningEngineError> {
    // 1. Validate request
    validate_request(request)?;

    let mut output_offerings = Vec::with_capacity(request.offerings.len());
    let mut warnings = Vec::new();

    // 2. Build letter source from letter_sets
    let letter_source = build_letter_source(&request.letter_sets);

    // 3. Process each offering
    for offering_input in &request.offerings {
        let sections = compute_sections(offering_input, &request.defaults, &letter_source, &mut warnings)?;
        output_offerings.push(SectioningOfferingOutput {
            key: offering_input.key.clone(),
            sections,
        });
    }

    // 4. Validate output
    validate_output(&request.offerings, &output_offerings)?;

    Ok(SectioningPlanResponse {
        version: request.version.clone(),
        offerings: output_offerings,
        warnings,
    })
}

fn validate_request(request: &SectioningPlanRequest) -> Result<(), PlanningEngineError> {
    // Check version
    if request.version != "1" {
        return Err(PlanningEngineError::InvalidRequest(format!(
            "Unsupported version: {}. Only version 1 is supported.",
            request.version
        )));
    }

    // Check min_tail_ratio
    if !(0.0..=1.0).contains(&request.defaults.min_tail_ratio) {
        return Err(PlanningEngineError::InvalidRequest(format!(
            "min_tail_ratio must be between 0 and 1, got {}",
            request.defaults.min_tail_ratio
        )));
    }

    // Check for duplicate offering keys
    let mut keys = std::collections::HashSet::new();
    for offering in &request.offerings {
        if !keys.insert(&offering.key) {
            return Err(PlanningEngineError::InvalidRequest(format!(
                "Duplicate offering key: {}",
                offering.key
            )));
        }

        // Validate individual offering fields
        if offering.key.is_empty() {
            return Err(PlanningEngineError::InvalidRequest("offering key cannot be empty".into()));
        }
        if offering.batch.is_empty() {
            return Err(PlanningEngineError::InvalidRequest("batch cannot be empty".into()));
        }
        if offering.semester.is_empty() {
            return Err(PlanningEngineError::InvalidRequest("semester cannot be empty".into()));
        }
        if offering.course_code.is_empty() {
            return Err(PlanningEngineError::InvalidRequest("course_code cannot be empty".into()));
        }
        if offering.section_prefix.is_empty() {
            return Err(PlanningEngineError::InvalidRequest("section_prefix cannot be empty".into()));
        }
        if offering.capacity < 1 {
            return Err(PlanningEngineError::InvalidRequest(format!(
                "capacity must be >= 1, got {}",
                offering.capacity
            )));
        }
        if offering.demand_count < 0 {
            return Err(PlanningEngineError::InvalidRequest(format!(
                "demand_count must be >= 0, got {}",
                offering.demand_count
            )));
        }
    }

    Ok(())
}

fn build_letter_source(letter_sets: &[crate::contract::LetterSet]) -> LetterSource {
    // Flatten all letter sets into a single list
    let mut all_letters = Vec::new();
    for set in letter_sets {
        for letter in &set.letters {
            if !all_letters.contains(letter) {
                all_letters.push(letter.clone());
            }
        }
    }

    if all_letters.is_empty() {
        LetterSource::Generated
    } else {
        LetterSource::Custom(all_letters)
    }
}

fn compute_sections(
    offering: &SectioningOfferingInput,
    defaults: &crate::contract::SectioningDefaults,
    letter_source: &LetterSource,
    warnings: &mut Vec<crate::contract::PlannerWarning>,
) -> Result<Vec<SectionPlanOutput>, PlanningEngineError> {
    // For demand_count = 0, return zero sections
    if offering.demand_count == 0 {
        return Ok(vec![]);
    }

    // Compute section sizes
    let min_tail_hundredths = (defaults.min_tail_ratio * 100.0).round() as u32;
    let input = PlanInput {
        enrolled: offering.demand_count as u32,
        cap: offering.capacity as u32,
        min_tail_hundredths,
        strategy: match defaults.strategy {
            SectioningStrategy::FillThenRebalance => crate::engine::sectioning::Strategy::FillThenRebalance,
            SectioningStrategy::Even => crate::engine::sectioning::Strategy::Even,
        },
    };

    let sizes = plan_sizes(&input).map_err(|e| {
        PlanningEngineError::ComputationError(format!(
            "Failed to compute section sizes for {}: {}",
            offering.key, e
        ))
    })?;

    // Normalize letter set
    let normalized_letters = normalize_letters(&letter_source.nth_list(sizes.len()))
        .map_err(|e| {
            PlanningEngineError::ComputationError(format!(
                "Failed to normalize letters for {}: {}",
                offering.key, e
            ))
        })?;

    // Build sections
    let total_sections = sizes.len();
    let mut sections = Vec::with_capacity(total_sections);
    for (idx, &size) in sizes.iter().enumerate() {
        let seq = (idx + 1) as i32;
        let (letter, section_id) = if total_sections > 1 {
            let l = letter_at(idx, &normalized_letters);
            let sid = build_section_id(&offering.section_prefix, &l);
            (l, sid)
        } else {
            (String::new(), offering.section_prefix.clone())
        };

        // Validate section ID
        if !validate_section_id(&section_id) {
            warnings.push(crate::contract::PlannerWarning {
                code: "INVALID_SECTION_ID".into(),
                message: format!("Generated section ID '{}' appears invalid", section_id),
                details: None,
            });
        }

        sections.push(SectionPlanOutput {
            seq,
            section_id,
            section_letters: letter,
            capacity: size as i32,
            enrolled: size as i32,
        });
    }

    Ok(sections)
}

fn validate_output(
    inputs: &[SectioningOfferingInput],
    outputs: &[SectioningOfferingOutput],
) -> Result<(), PlanningEngineError> {
    // Check that all input offerings have output
    let input_keys: std::collections::HashSet<&str> = inputs.iter().map(|o| o.key.as_str()).collect();
    let output_keys: std::collections::HashSet<&str> = outputs.iter().map(|o| o.key.as_str()).collect();

    for key in &input_keys {
        if !output_keys.contains(*key) {
            return Err(PlanningEngineError::ValidationError(format!(
                "Missing output for input offering: {}",
                key
            )));
        }
    }

    // Check for extra output offerings
    for key in &output_keys {
        if !input_keys.contains(*key) {
            return Err(PlanningEngineError::ValidationError(format!(
                "Extra output offering not in input: {}",
                key
            )));
        }
    }

    // Validate each offering's sections
    for output in outputs {
        let input = inputs.iter().find(|i| i.key == output.key).unwrap();

        let total_enrolled: i32 = output.sections.iter().map(|s| s.enrolled).sum();
        if total_enrolled != input.demand_count {
            return Err(PlanningEngineError::ValidationError(format!(
                "Enrolled sum {} does not match demand_count {} for offering {}",
                total_enrolled, input.demand_count, output.key
            )));
        }

        let total_capacity: i32 = output.sections.iter().map(|s| s.capacity).sum();
        if total_capacity < input.demand_count {
            return Err(PlanningEngineError::ValidationError(format!(
                "Total capacity {} is less than demand_count {} for offering {}",
                total_capacity, input.demand_count, output.key
            )));
        }

        // Check all capacities <= configured capacity
        for section in &output.sections {
            if section.capacity > input.capacity {
                return Err(PlanningEngineError::ValidationError(format!(
                    "Section capacity {} exceeds configured capacity {} for offering {}",
                    section.capacity, input.capacity, output.key
                )));
            }
        }

        // Check section sequences are contiguous from 1
        for (idx, section) in output.sections.iter().enumerate() {
            if section.seq != (idx + 1) as i32 {
                return Err(PlanningEngineError::ValidationError(format!(
                    "Section sequence not contiguous for offering {}: expected {}, got {}",
                    output.key, idx + 1, section.seq
                )));
            }
        }

        // Check section IDs are unique within offering
        let mut section_ids = std::collections::HashSet::new();
        for section in &output.sections {
            if !section_ids.insert(&section.section_id) {
                return Err(PlanningEngineError::ValidationError(format!(
                    "Duplicate section ID '{}' within offering {}",
                    section.section_id, output.key
                )));
            }
        }

        // Check section letters are unique within offering
        let mut section_letters = std::collections::HashSet::new();
        for section in &output.sections {
            if !section_letters.insert(&section.section_letters) {
                return Err(PlanningEngineError::ValidationError(format!(
                    "Duplicate section letters '{}' within offering {}",
                    section.section_letters, output.key
                )));
            }
        }
    }

    Ok(())
}
