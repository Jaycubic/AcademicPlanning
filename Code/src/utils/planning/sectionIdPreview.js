// src/utils/planning/sectionIdPreview.js
/**
 * JS port of the Rust resolveRule / buildSectionId logic.
 * FOR UI PREVIEWS ONLY — the server is authoritative.
 *
 * copy of server fixture; server is authoritative.
 */

/**
 * @typedef {{
 *   batch_regex: string,
 *   unit_regex: string,
 *   program_prefix: string,
 *   unit_token: 'BATCH'|'UNIT_CODE'|'CUSTOM',
 *   number_mode: 'SEQUENTIAL'|'FIXED',
 *   fixed_number?: string,
 *   enabled: boolean,
 *   priority: number
 * }} SectionIdRule
 */

/**
 * Resolves which rule applies for a given batch/semester/unit.
 * @param {SectionIdRule[]} rules - sorted by priority ascending
 * @param {{ batch: string, unitCode: string }} ctx
 * @returns {SectionIdRule|null}
 */
export function resolveRule(rules, { batch, unitCode }) {
  const sorted = [...rules].sort((a, b) => a.priority - b.priority);
  for (const rule of sorted) {
    if (!rule.enabled) continue;
    try {
      const batchRe = new RegExp(rule.batch_regex, 'i');
      const unitRe = new RegExp(rule.unit_regex, 'i');
      if (batchRe.test(batch) && unitRe.test(unitCode)) {
        return rule;
      }
    } catch {
      // Invalid regex in rule — skip
    }
  }
  return null;
}

/**
 * Builds a section ID string (UI preview).
 * @param {SectionIdRule} rule
 * @param {{
 *   batch: string,
 *   semesterNo: number,
 *   letters: string,      // e.g. 'A', 'B', 'ABCD'
 *   totalSections: number,
 *   unitCode: string,
 * }} ctx
 * @returns {string|null}
 */
export function buildSectionId(rule, { batch, semesterNo, letters, unitCode }) {
  if (!rule) return null;

  let prefix = rule.program_prefix ?? '';

  // Unit token
  let unit = '';
  switch (rule.unit_token) {
    case 'BATCH':
      unit = batch ?? '';
      break;
    case 'UNIT_CODE':
      unit = unitCode ?? '';
      break;
    case 'CUSTOM':
      unit = rule.program_prefix ?? '';
      prefix = '';
      break;
    default:
      unit = '';
  }

  // Number part
  let num = '';
  if (rule.number_mode === 'FIXED') {
    num = rule.fixed_number ?? '';
  } else {
    // SEQUENTIAL: use semesterNo if available
    num = semesterNo != null ? String(semesterNo) : '';
  }

  const sectionLetter = letters?.toUpperCase() ?? '';
  const id = `${prefix}${unit}${num}${sectionLetter}`;
  return id || null;
}

/**
 * Preview helper — combines resolveRule + buildSectionId.
 * @param {SectionIdRule[]} rules
 * @param {{ batch, semesterNo, letters, totalSections, unitCode }} ctx
 * @returns {{ id: string|null, matchedRule: SectionIdRule|null }}
 */
export function previewSectionId(rules, ctx) {
  const rule = resolveRule(rules, ctx);
  const id = buildSectionId(rule, ctx);
  return { id, matchedRule: rule };
}
