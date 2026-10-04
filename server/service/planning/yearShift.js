// server/service/planning/yearShift.js
'use strict';

const { academicYearStart, cohortYearIndex } = require('./planningConfig');

/**
 * Shifts every 4-digit year in a batch string by delta.
 * e.g. ('UGLE2026/BDES2026', +1) -> 'UGLE2027/BDES2027'
 * ('PGB2026', -1) -> 'PGB2025'
 * @param {string} batch
 * @param {number} delta
 * @returns {string}
 */
function shiftBatchYears(batch, delta) {
  if (!batch || typeof batch !== 'string' || typeof delta !== 'number' || delta === 0) {
    return batch || '';
  }

  return batch.replace(/\d{4}/g, (yearStr) => {
    const y = parseInt(yearStr, 10);
    return String(y + delta);
  });
}

/**
 * Shifts an academic year string by delta.
 * e.g. ('AY 2027-28', -1) -> 'AY 2026-27'
 * ('2027-28', -1) -> '2026-27'
 * @param {string} ay
 * @param {number} delta
 * @returns {string}
 */
function shiftAcademicYear(ay, delta) {
  if (!ay || typeof ay !== 'string' || typeof delta !== 'number' || delta === 0) {
    return ay || '';
  }

  const match = ay.match(/^(.*?\b)(\d{4})-(\d{2,4})(\b.*)$/);
  if (!match) {
    // If just single year
    const singleMatch = ay.match(/^(.*?\b)(\d{4})(\b.*)$/);
    if (singleMatch) {
      const prefix = singleMatch[1];
      const y = parseInt(singleMatch[2], 10) + delta;
      const suffix = singleMatch[3];
      return `${prefix}${y}${suffix}`;
    }
    return ay;
  }

  const prefix = match[1];
  const startYear = parseInt(match[2], 10) + delta;
  const isFourDigitEnd = match[3].length === 4;
  const endYear = startYear + 1;
  const suffix = match[4];

  let endYearStr;
  if (isFourDigitEnd) {
    endYearStr = String(endYear);
  } else {
    // Two digits e.g. 27-28 -> (28 % 100)
    const twoDigit = Math.abs(endYear) % 100;
    endYearStr = twoDigit < 10 ? `0${twoDigit}` : String(twoDigit);
  }

  return `${prefix}${startYear}-${endYearStr}${suffix}`;
}

/**
 * Checks if a batch is demand-driven for a given cycle.
 * Batch must match config.demand_programs_regex AND its cohort year index
 * in cycle.academic_year must be in config.demand_years (default [2, 3, 4]).
 * @param {string} batch
 * @param {object} cycle
 * @returns {boolean}
 */
function isDemandDrivenBatch(batch, cycle) {
  if (!batch || !cycle) {
    return false;
  }

  const config = cycle.config || {};
  const regexStr = config.demand_programs_regex || '^(UGLE|BDES)\\d{4}$';
  const demandYears = Array.isArray(config.demand_years) ? config.demand_years : [2, 3, 4];

  try {
    const regex = new RegExp(regexStr);
    if (!regex.test(batch)) {
      return false;
    }
  } catch {
    return false;
  }

  const ayStart = academicYearStart(cycle.academic_year);
  if (!ayStart) {
    return false;
  }

  const yearIndex = cohortYearIndex(batch, ayStart);
  if (yearIndex === null) {
    return false;
  }

  return demandYears.includes(yearIndex);
}

module.exports = {
  shiftBatchYears,
  shiftAcademicYear,
  isDemandDrivenBatch,
};
