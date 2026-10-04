// server/service/planning/sectionFindings.js
'use strict';

const ruleTitles = require('./ruleTitles.json');

/**
 * Evaluates live validation findings (V005-V008) for a single section row.
 * Pure function: accepts section row in P4 §2.2 format or plain object with pf/sf.
 *
 * @param {object} row - section row
 * @param {object} [cfg] - cycle config
 * @returns {Array<{ rule: string, level: 'ERROR'|'WARN', message: string, title: string }>}
 */
function sectionFindings(row, cfg = {}) {
  const findings = [];
  if (!row) return findings;

  const pf = row.pf || row.primary;
  const sf = row.sf || row.secondary;
  const offeringCredits = Number(row.credits !== undefined ? row.credits : (row.offering_credits || 0));

  const pfPresent = !!(pf && !pf.is_tbd && (pf.faculty_id !== null || (pf.name && String(pf.name).trim())));
  const pfIsTbd = !!(pf && pf.is_tbd);
  const pfMissing = !pf || (!pfPresent && !pfIsTbd);

  const sfPresent = !!(sf && !sf.is_tbd && (sf.faculty_id !== null || (sf.name && String(sf.name).trim())));

  const pfCredits = Number(pf?.credits || 0);
  const sfCredits = Number(sf?.credits || 0);

  // V005: Credit allocation mismatch (when PF is present and pf + sf != offering credits)
  if (pfPresent) {
    if (pfCredits + sfCredits !== offeringCredits) {
      findings.push({
        rule: 'V005',
        level: 'ERROR',
        message: `PF ${pfCredits} + SF ${sfCredits} ≠ ${offeringCredits}`,
        title: ruleTitles.V005 || 'Credit allocation mismatch',
      });
    }
  }

  // V006: Primary faculty is TBD or unassigned
  if (pfMissing || pfIsTbd) {
    const allowTbd = cfg.allow_tbd_on_submit !== false;
    findings.push({
      rule: 'V006',
      level: allowTbd ? 'WARN' : 'ERROR',
      message: pfIsTbd ? 'Primary faculty is marked as TBD' : 'Primary faculty is unassigned',
      title: ruleTitles.V006 || 'Primary faculty is TBD or unassigned',
    });
  }

  // V007: Secondary faculty requires a valid primary faculty
  if (sfPresent && (pfMissing || pfIsTbd)) {
    findings.push({
      rule: 'V007',
      level: 'ERROR',
      message: 'Secondary faculty cannot be assigned without a valid primary faculty',
      title: ruleTitles.V007 || 'Secondary faculty requires a valid primary faculty',
    });
  }

  // V008: Named faculty missing employment type
  if (pfPresent && !pf.type && !pf.employment_type) {
    findings.push({
      rule: 'V008',
      level: 'WARN',
      message: `Primary faculty "${pf.name || pf.faculty_name_raw || 'Assigned'}" has no employment type specified`,
      title: ruleTitles.V008 || 'Named faculty missing employment type',
    });
  }
  if (sfPresent && !sf.type && !sf.employment_type) {
    findings.push({
      rule: 'V008',
      level: 'WARN',
      message: `Secondary faculty "${sf.name || sf.faculty_name_raw || 'Assigned'}" has no employment type specified`,
      title: ruleTitles.V008 || 'Named faculty missing employment type',
    });
  }

  return findings;
}

module.exports = {
  sectionFindings,
};
