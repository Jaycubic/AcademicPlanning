// server/service/planning/generation/sectioningPayload.js
// Builds the Rust sectioning payload from a Plan IR.
// The payload contains no DB IDs except the offering key for correlation.

/**
 * Builds the complete sectioning payload for the Rust stateless section engine.
 *
 * @param {object} plan - Plan IR from Phase 2
 * @param {Array} sectionCoding - SectionCoding rows for letter configuration
 * @param {Array} sectionIdRules - PlanSectionIdRule rows for section ID construction
 * @returns {object} SectioningPlanRequest
 */
function buildSectioningPayload(plan, sectionCoding = [], sectionIdRules = []) {
  if (!plan || !Array.isArray(plan.offerings)) {
    throw new Error('Invalid Plan IR: offerings array required');
  }

  const letterSets = buildLetterSets(sectionCoding);
  const defaultCapacity = plan.cycle?.defaultCapacity || 40;
  const demandOfferings = (plan.offerings || []).filter(
    o => o.source === 'DEMAND' || o.sectionsFromDemand
  );
  const offerings = demandOfferings.map(offering => ({
    key: offering.key,
    batch: offering.batch,
    semester: offering.semester,
    course_code: offering.courseCode,
    demand_count: offering.demandCount || 0,
    capacity: offering.capacityResolved || offering.capacity || defaultCapacity,
    section_prefix: buildSectionPrefix(offering, sectionIdRules),
  }));

  return {
    version: '1',
    defaults: {
      strategy: 'FILL_THEN_REBALANCE',
      min_tail_ratio: 0.75,
    },
    letter_sets: letterSets,
    offerings,
  };
}

/**
 * Builds the section prefix for an offering based on section ID rules.
 * This is a simplified version that uses a default pattern when no rule matches.
 *
 * @param {object} offering - Offering IR
 * @param {Array} sectionIdRules - Section ID rules
 * @returns {string} Section prefix
 */
function buildSectionPrefix(offering, sectionIdRules = []) {
  // Simple heuristic: use program prefix + unit token
  // For UG batches: UG + SEM
  // For PG batches: PG + TERM
  
  const batch = offering.batch || '';
  const semester = offering.semester || '';
  
  if (batch.startsWith('UG')) {
    if (semester.toLowerCase().includes('sem')) {
      return 'UGSEM';
    }
    return 'UGTERM';
  } else if (batch.startsWith('PG') || batch.startsWith('PGB')) {
    if (semester.toLowerCase().includes('sem')) {
      return 'PGSEM';
    }
    return 'PGTERM';
  }
  
  // Fallback: use first 6 chars of batch
  return batch.substring(0, 6).toUpperCase();
}

/**
 * Builds letter sets from SectionCoding configuration.
 * Flattens per-row letter arrays into a single collection.
 *
 * @param {Array} sectionCoding - SectionCoding rows
 * @returns {Array} LetterSet array
 */
function buildLetterSets(sectionCoding = []) {
  if (!Array.isArray(sectionCoding) || sectionCoding.length === 0) {
    // Default to standard A-Z letters
    return [
      {
        code: 'DEFAULT',
        letters: Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i)),
      },
    ];
  }

  // Flatten all letter sets
  const allLetters = new Set();
  for (const row of sectionCoding) {
    if (row.section_alphabet) {
      const letters = typeof row.section_alphabet === 'string'
        ? row.section_alphabet.split(',').map(s => s.trim().toUpperCase())
        : row.section_alphabet;
      for (const letter of letters) {
        if (letter && letter.length > 0) {
          allLetters.add(letter);
        }
      }
    }
  }

  if (allLetters.size === 0) {
    return [
      {
        code: 'DEFAULT',
        letters: Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i)),
      },
    ];
  }

  return [
    {
      code: 'CUSTOM',
      letters: Array.from(allLetters).sort(),
    },
  ];
}

module.exports = {
  buildSectioningPayload,
  buildSectionPrefix,
  buildLetterSets,
};
