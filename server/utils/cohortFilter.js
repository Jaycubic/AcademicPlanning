// server/utils/cohortFilter.js
//
// Generates an optional Sequelize WHERE fragment that narrows DegreeProgressAudit
// queries to a specific student cohort (e.g., only 4th-year students).
//
// Usage:
//   const { buildCohortFilter } = require('../utils/cohortFilter');
//   const cohortFilter = buildCohortFilter(req.body.fourthYearIds);
//   where: { class_year: batch, ...cohortFilter, ... }

const { Op } = require('sequelize');

/**
 * @param {string[]|null} fourthYearIds - Canonical student IDs to INCLUDE.
 *   Pass null / undefined / [] to audit all students (no cohort gate).
 * @returns {Object} Sequelize WHERE fragment — spreads cleanly into any where clause.
 */
function buildCohortFilter(fourthYearIds) {
  if (!fourthYearIds || !Array.isArray(fourthYearIds) || fourthYearIds.length === 0) {
    return {}; // No cohort restriction — audit whole batch
  }
  return { student_id: { [Op.in]: fourthYearIds } };
}

module.exports = { buildCohortFilter };
