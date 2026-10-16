// server/service/planning/generation/sectioningPayload.js
// Builds the Rust sectioning payload from a Plan IR.
// The payload contains no DB IDs except the offering key for correlation.

const { normalizeSemester } = require('../normalizers');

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
    o => (o.source === 'DEMAND' || o.sectionsFromDemand) && o.source !== 'COPY_FORWARD'
  );
  const offerings = demandOfferings.map(offering => ({
    key: offering.key,
    batch: offering.batch,
    semester: offering.semester,
    course_code: offering.courseCode || offering.course_code,
    // Phase 3: use calibrated sectionDemand when available
    demand_count: offering.sectionDemand ?? offering.demandCount ?? 0,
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
 * Uses PlanSectionIdRule rows (priority ordered) to match batch regex + unit regex.
 *
 * Result format: <program_prefix><unit_token><number>
 * e.g. UGSEM7, UGTERM4, PGTERM3, PGPEIT2, MSCSEM3, PHDSEM5
 *
 * @param {object} offering - Offering IR
 * @param {Array} sectionIdRules - Section ID rules sorted by priority ASC
 * @returns {string} Section prefix
 */
function buildSectionPrefix(offering, sectionIdRules = []) {
  const batch = offering.batch || '';
  const semester = offering.semester || '';
  const semNorm = normalizeSemester(semester);
  const semUnit = (semNorm.unit || '').toUpperCase();

  // Try to match against configured rules (sorted by priority)
  for (const rule of sectionIdRules) {
    if (!rule.enabled) continue;

    // Match batch regex
    try {
      const batchRe = new RegExp(rule.batch_regex || '');
      if (!batchRe.test(batch)) continue;
    } catch {
      continue;
    }

    // Match unit regex
    if (rule.unit_regex) {
      try {
        const unitRe = new RegExp(rule.unit_regex, 'i');
        if (!unitRe.test(semUnit) && !unitRe.test(semester)) continue;
      } catch {
        continue;
      }
    }

    // Matched! Build the prefix
    const progPrefix = rule.program_prefix || 'UG';
    const unitToken = rule.unit_token || 'SEM';

    // Resolve semester number
    let semNo;
    if (rule.number_mode === 'FIXED' && rule.fixed_number != null) {
      semNo = rule.fixed_number;
    } else {
      // FROM_SEMESTER: extract number from semester string
      semNo = extractSemesterNumber(semester, semNorm);
    }

    return `${progPrefix}${unitToken}${semNo != null ? semNo : ''}`;
  }

  // Fallback: use heuristic-based approach
  return buildSectionPrefixFallback(batch, semester, semNorm, semUnit);
}

/**
 * Extracts the semester number from the semester string.
 * Examples:
 *   "Sem 7/8" → 7 (first number in range)
 *   "Sem-3/4" → 3
 *   "Term 1/2" → 1
 *   "Sem 5" → 5
 *   "Term 3" → 3
 *
 * @param {string} semester
 * @param {object} semNorm - Normalized semester
 * @returns {number|null}
 */
function extractSemesterNumber(semester, semNorm) {
  // If normalization found a range, use the first number
  if (semNorm.range && semNorm.range.length > 0) {
    return semNorm.range[0];
  }

  // If normalization found a single number
  if (semNorm.no != null) {
    return semNorm.no;
  }

  // Try regex extraction from raw semester
  const numMatch = String(semester).match(/(\d+)/);
  if (numMatch) {
    return parseInt(numMatch[1], 10);
  }

  return null;
}

/**
 * Fallback section prefix builder when no rule matches.
 * Uses heuristic detection based on batch family.
 *
 * @param {string} batch
 * @param {string} semester
 * @param {object} semNorm
 * @param {string} semUnit
 * @returns {string}
 */
function buildSectionPrefixFallback(batch, semester, semNorm, semUnit) {
  const semNo = extractSemesterNumber(semester, semNorm);
  const numSuffix = semNo != null ? semNo : '';

  // UGLE / BDES → UG
  if (/^(UGLE|BDES)/i.test(batch)) {
    if (semUnit === 'TERM' || /term/i.test(semester)) {
      return `UGTERM${numSuffix}`;
    }
    return `UGSEM${numSuffix}`;
  }

  // PGB / PGC → PG
  if (/^PG[BC]/i.test(batch)) {
    if (semUnit === 'SEM' || /sem/i.test(semester)) {
      return `PGSEM${numSuffix}`;
    }
    return `PGTERM${numSuffix}`;
  }

  // PGPEI → PGPEI + T
  if (/^PGPEI/i.test(batch)) {
    return `PGPEIT${numSuffix}`;
  }

  // MSC → MSC + SEM
  if (/^MSC/i.test(batch)) {
    return `MSCSEM${numSuffix}`;
  }

  // PHD → PHD + SEM
  if (/^PHD/i.test(batch)) {
    return `PHDSEM${numSuffix}`;
  }

  // IST / FSP / other
  if (/^IST/i.test(batch)) {
    return `ISTSEM${numSuffix}`;
  }

  // Unknown: use first 4 chars of batch
  return `${batch.substring(0, 4).toUpperCase()}${numSuffix}`;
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
  buildSectionPrefixFallback,
  extractSemesterNumber,
  buildLetterSets,
};
