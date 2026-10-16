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

  // Phase 1C / Defect D2: Compute checks only against offerings sent to the sectioner
  const payloadOfferings = plan.offerings.filter(
    o => (o.source === 'DEMAND' || o.sectionsFromDemand) && o.source !== 'COPY_FORWARD'
  );
  const payloadKeys = new Set(payloadOfferings.map(o => o.key));
  const outputKeys = new Set(result.offerings.map(o => o.key));

  for (const key of payloadKeys) {
    if (!outputKeys.has(key)) {
      throw new Error(`Missing output for input offering: ${key}`);
    }
  }

  // Check for extra output offerings
  for (const key of outputKeys) {
    if (!payloadKeys.has(key)) {
      throw new Error(`Extra output offering not in input: ${key}`);
    }
  }

  const rustOutputMap = new Map(result.offerings.map(o => [o.key, o]));

  // Merge sections into Plan IR
  const updatedOfferings = plan.offerings.map(offering => {
    // Phase 1C: If COPY_FORWARD (or not in sectioning payload), preserve unchanged
    if (offering.source === 'COPY_FORWARD' || !payloadKeys.has(offering.key)) {
      return offering;
    }

    const rustOutput = rustOutputMap.get(offering.key);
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
