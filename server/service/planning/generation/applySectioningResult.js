// server/service/planning/generation/applySectioningResult.js
// Merges the Rust sectioning result into the Plan IR.
// Replaces sections array while preserving offering metadata.

/**
 * Applies the Rust sectioning result to the Plan IR.
 *
 * Behavior:
 * - Match by offering.key
 * - Reject missing output for any input offering
 * - Reject extra output offering keys
 * - Replace only the sections array
 * - Preserve offering metadata
 * - Preserve source mode
 * - Ensure faculty = []
 *
 * @param {object} plan - Plan IR from Phase 2
 * @param {object} result - SectioningPlanResponse from Rust
 * @returns {object} Updated Plan IR
 */
function applySectioningResult(plan, result) {
  if (!plan || !Array.isArray(plan.offerings)) {
    throw new Error('Invalid Plan IR: offerings array required');
  }

  if (!result || !Array.isArray(result.offerings)) {
    throw new Error('Invalid Rust result: offerings array required');
  }

  // Check that all input offerings have output
  const inputKeys = new Set(plan.offerings.map(o => o.key));
  const outputKeys = new Set(result.offerings.map(o => o.key));

  for (const key of inputKeys) {
    if (!outputKeys.has(key)) {
      throw new Error(`Missing output for input offering: ${key}`);
    }
  }

  // Check for extra output offerings
  for (const key of outputKeys) {
    if (!inputKeys.has(key)) {
      throw new Error(`Extra output offering not in input: ${key}`);
    }
  }

  // Merge sections into Plan IR
  const updatedOfferings = plan.offerings.map(offering => {
    const rustOutput = result.offerings.find(o => o.key === offering.key);
    if (!rustOutput) {
      throw new Error(`No Rust output for offering: ${offering.key}`);
    }

    // Build section IR from Rust output
    const sections = rustOutput.sections.map(section => ({
      seq: section.seq,
      sectionId: section.section_id,
      sectionLetters: section.section_letters,
      capacity: section.capacity,
      enrolled: section.enrolled,
      faculty: [], // Always empty during generation
    }));

    // Preserve all offering metadata, only replace sections
    return {
      ...offering,
      sections,
    };
  });

  return {
    ...plan,
    offerings: updatedOfferings,
  };
}

module.exports = {
  applySectioningResult,
};
