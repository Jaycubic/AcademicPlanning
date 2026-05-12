// server/utils/cohortFilter.js
//
// Generates an optional Sequelize WHERE fragment that narrows DegreeProgressAudit
// queries to a specific student cohort (e.g., only 4th-year students).
//
// Usage:
//   const { buildCohortFilter } = require('../utils/cohortFilter');
//   const cohortFilter = buildCohortFilter(req.body.fourthYearIds, req.body.cohortMode);
//   where: { class_year: batch, ...cohortFilter, ... }

const { Op } = require('sequelize');

/**
 * @param {string[]|null} fourthYearIds - Canonical student IDs for cohort gating.
 *   Pass null / undefined / [] to audit all students (no cohort gate).
 * @param {'include'|'exclude'} mode
 *   'include' (default) → only audit students IN the list  (4th-Year Continuing gate)
 *   'exclude'           → only audit students NOT IN the list (3rd-Year Graduating gate)
 * @returns {Object} Sequelize WHERE fragment — spreads cleanly into any where clause.
 */
function buildCohortFilter(fourthYearIds, mode = 'include') {
  if (!fourthYearIds || !Array.isArray(fourthYearIds) || fourthYearIds.length === 0) {
    return {}; // No cohort restriction — audit whole batch
  }
  if (mode === 'exclude') {
    return { student_id: { [Op.notIn]: fourthYearIds } };
  }
  return { student_id: { [Op.in]: fourthYearIds } };
}

module.exports = { buildCohortFilter };
