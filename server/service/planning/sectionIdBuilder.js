// server/service/planning/sectionIdBuilder.js
'use strict';

/**
 * Resolves the matching section ID rule for a given batch and parsed semester.
 * Rules are evaluated in priority order (lowest priority integer first).
 * @param {Array<object>} rules - list of rule objects
 * @param {string} batch - cohort batch string (e.g. 'UGLE2026')
 * @param {{ unit: string|null, no: number|null }} parsedSemester - parsed semester object
 * @returns {object|null}
 */
function resolveRule(rules, batch, parsedSemester) {
  if (!Array.isArray(rules) || !batch) {
    return null;
  }

  // Filter enabled and sort by priority ascending
  const enabledRules = rules
    .filter(r => r && (r.enabled === undefined || r.enabled === true))
    .slice()
    .sort((a, b) => (a.priority || 0) - (b.priority || 0));

  const unit = parsedSemester?.unit || '';

  for (const rule of enabledRules) {
    try {
      const batchRe = new RegExp(rule.batch_regex);
      const unitRe = new RegExp(rule.unit_regex || '.*');

      if (batchRe.test(batch) && unitRe.test(unit)) {
        return rule;
      }
    } catch (err) {
      console.error(`Invalid regex in rule ID ${rule.id}:`, err.message);
    }
  }

  return null;
}

/**
 * Builds the canonical section ID from a rule, parsed semester, and letter(s).
 * @param {object|null} rule - matched section ID rule
 * @param {{ unit: string|null, no: number|null }} parsedSemester - parsed semester object
 * @param {string} letters - letter(s) e.g. 'A', 'AA', 'ABCD'
 * @param {object} [options]
 * @param {number} [options.totalSections=1] - total sections in this offering
 * @param {'NONE'|'A'} [options.singleSectionSuffix='NONE'] - suffix mode when single section
 * @returns {string|null}
 */
function buildSectionId(rule, parsedSemester, letters, options = {}) {
  if (!rule || !parsedSemester) {
    return null;
  }

  const { totalSections = 1, singleSectionSuffix = 'NONE' } = options;

  let number;
  if (rule.number_mode === 'FIXED') {
    number = rule.fixed_number;
    if (number === null || number === undefined) {
      return null;
    }
  } else if (rule.number_mode === 'FROM_SEMESTER') {
    if (parsedSemester.no === null || parsedSemester.no === undefined) {
      return null;
    }
    number = parsedSemester.no;
  } else {
    return null;
  }

  const base = `${rule.program_prefix}${rule.unit_token}${number}`;

  if (totalSections === 1 && singleSectionSuffix === 'NONE') {
    return base;
  }

  return `${base}${letters || ''}`;
}

module.exports = {
  resolveRule,
  buildSectionId,
};
