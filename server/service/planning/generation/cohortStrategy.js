// server/service/planning/generation/cohortStrategy.js
'use strict';

const { academicYearStart } = require('../planningConfig');
const { normalizeBatch } = require('../normalizers');

/**
 * Parses batch string into constituent program and batch year.
 * Examples:
 *   'UGLE2026' -> { program: 'UGLE', year: 2026 }
 *   'BDES2025' -> { program: 'BDES', year: 2025 }
 *   'DES2025'  -> { program: 'BDES', year: 2025 }
 *   'UGLE2026/BDES2026' -> { program: 'UGLE', year: 2026 }
 *   'PGB2027' -> { program: 'PGB', year: 2027 }
 *
 * @param {string} batch
 * @returns {{ program: string|null, year: number|null }}
 */
function parseBatch(batch) {
  if (!batch || typeof batch !== 'string') {
    return { program: null, year: null };
  }

  const normalized = normalizeBatch(batch);
  // Match program prefix and 4-digit year
  const match = normalized.match(/^([A-Za-z]+)\s*(\d{4})/);
  if (!match) {
    return { program: null, year: null };
  }

  let program = match[1].toUpperCase();
  if (program === 'DES') {
    program = 'BDES';
  }

  return {
    program,
    year: parseInt(match[2], 10),
  };
}

/**
 * Extracts the program code from a batch name.
 * e.g. 'UGLE2026' -> 'UGLE', 'BDES2024' -> 'BDES'
 *
 * @param {string} batch
 * @returns {string|null}
 */
function getProgramCode(batch) {
  const { program } = parseBatch(batch);
  return program;
}

/**
 * Calculates cohort year index (1-based: 1 for 1st year, 2 for 2nd year, etc.).
 * Formula: academicYearStart(ay) - batchYear + 1.
 * e.g. batchYear 2026 in AY 2027-28 -> 2027 - 2026 + 1 = 2 (Year 2).
 *
 * @param {object} params
 * @param {string} params.batch - Batch identifier
 * @param {string} params.academicYear - Academic year string
 * @returns {number|null}
 */
function calculateCohortYear({ batch, academicYear }) {
  const { year: batchYear } = parseBatch(batch);
  if (!batchYear) return null;

  const startYear = academicYearStart(academicYear);
  if (!startYear) return null;

  const cohortYear = startYear - batchYear + 1;
  return cohortYear > 0 ? cohortYear : null;
}

/**
 * Checks if the batch program is configured for demand-driven planning.
 * Default demand programs: ['UGLE', 'BDES'].
 *
 * @param {string} batch
 * @param {object} [config]
 * @returns {boolean}
 */
function isDemandProgram(batch, config = {}) {
  const program = getProgramCode(batch);
  if (!program) return false;

  const demandPrograms = config?.generation?.demandPrograms ||
    config?.demand_programs ||
    ['UGLE', 'BDES'];

  return demandPrograms.map((p) => String(p).toUpperCase()).includes(program);
}

/**
 * Checks if a batch in the target academic year is a demand-driven cohort.
 * Default: UGLE/BDES in cohort years [2, 3, 4].
 * Year 1 is excluded from demand and handled via copy-forward.
 *
 * @param {object} params
 * @param {string} params.batch
 * @param {string} params.academicYear
 * @param {object} [params.config]
 * @returns {boolean}
 */
function isDemandCohort({ batch, academicYear, config = {} }) {
  if (!isDemandProgram(batch, config)) return false;

  const cohortYear = calculateCohortYear({ batch, academicYear });
  if (cohortYear === null) return false;

  const demandCohortYears = config?.generation?.demandCohortYears ||
    config?.demand_years ||
    [2, 3, 4];

  return demandCohortYears.includes(cohortYear);
}

/**
 * Determines the generation mode for a batch in a target academic year.
 * Returns:
 *   'DEMAND'       -> Driven by student course allocation ledger
 *   'COPY_FORWARD' -> Structure copied forward from previous plan
 *   'UNRESOLVED'   -> Unparseable batch or unknown structure
 *
 * @param {object} params
 * @param {string} params.batch
 * @param {string} params.academicYear
 * @param {object} [params.config]
 * @returns {'DEMAND'|'COPY_FORWARD'|'UNRESOLVED'}
 */
function getGenerationMode({ batch, academicYear, config = {} }) {
  if (!batch || typeof batch !== 'string') {
    return 'UNRESOLVED';
  }

  const { program, year } = parseBatch(batch);
  if (!program || !year) {
    return 'UNRESOLVED';
  }

  if (isDemandCohort({ batch, academicYear, config })) {
    return 'DEMAND';
  }

  // All non-demand cohorts (first-year UG, PG programs PGB/PGC, MSC, PHD) default to COPY_FORWARD
  const copyForwardOther = config?.generation?.copyForwardOtherPrograms !== false;
  if (copyForwardOther) {
    return 'COPY_FORWARD';
  }

  return 'UNRESOLVED';
}

module.exports = {
  parseBatch,
  getProgramCode,
  calculateCohortYear,
  isDemandProgram,
  isDemandCohort,
  getGenerationMode,
};
