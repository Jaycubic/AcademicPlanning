// server/service/planning/planningConfig.js
'use strict';

const DEFAULT_CONFIG = {
  demand_years: [2, 3, 4],                      // UG years driven by Major/Minor demand (Q2)
  demand_programs_regex: '^(UGLE|BDES)\\d{4}$',
  single_section_suffix: 'NONE',              // or 'A'
  allow_tbd_on_submit: true,
  employment_types: ['Regular', 'Visiting', 'Adjunct', 'Academic Specialist'],
  strength_filter: { active_values: ['yes', 'y', 'true', '1', 'active'] },   // finalized from discovery (Q7)
  attribute_mixed_rule: 'CORE_WINS',          // Q4
  sufficiency_rule: 'STRENGTH_MINUS_REQUIRED',// Q1
  copy_forward_year_shift: 1,
  feedback_scale_max: 5,
  feedback_bands: { good: 0.8, ok: 0.7 },
  feedback_terms_default: 6,
  section_size_limits: { min: 10, max: 150 },
  default_headroom: 0,
  generation: {
    demandCalibration: {
      minorK: 0.25,
      uptake: {
        Core: 0.9,
        Elective: 0.5,
        default: 0.7,
      },
    },
  },
  allocation: {
    batches: [],
    academicYear: null,
    attributeRules: {
      mandatory: ['Core', 'Capstone', 'Foundation Core'],
      elective: ['Elective', 'Liberal Education', 'Value Added Courses', 'Experiential Learning'],
    },
    batchWideCategories: ['Foundation Core', 'Liberal Education', 'Value Added Courses', 'Experiential Learning'],
    excludeCompleted: true,
    minTermCredits: { UG: null, PG: null },
  },
};

function isValidAcademicYear(value) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(value || ''));
  if (!match) return false;
  return Number(match[2]) === (Number(match[1]) + 1) % 100;
}

function normalizeStoredAcademicYear(value) {
  const year = String(value || '').trim().replace(/^AY\s+/i, '');
  return isValidAcademicYear(year) ? year : '';
}

function getCycleAcademicYear(cycle) {
  const year = normalizeStoredAcademicYear(cycle?.academic_year || cycle?.academicYear);
  if (!year) {
    const error = new Error('Cycle academic_year must use the exact YYYY-YY format, for example 2025-26.');
    error.status = 400;
    error.code = 'INVALID_ACADEMIC_YEAR';
    throw error;
  }
  return year;
}

/**
 * Validates a planning configuration object.
 * Throws { code: 'CONFIG_INVALID', message: string } if validation fails.
 * @param {object} cfg
 * @returns {object} validated config
 */
function validateConfig(cfg) {
  if (!cfg || typeof cfg !== 'object') {
    const err = new Error('Config must be a non-null object');
    err.code = 'CONFIG_INVALID';
    throw err;
  }

  if (cfg.demand_years !== undefined) {
    if (!Array.isArray(cfg.demand_years) || !cfg.demand_years.every(y => typeof y === 'number' && Number.isInteger(y))) {
      const err = new Error('demand_years must be an array of integers');
      err.code = 'CONFIG_INVALID';
      throw err;
    }
  }

  if (cfg.demand_programs_regex !== undefined) {
    try {
      new RegExp(cfg.demand_programs_regex);
    } catch {
      const err = new Error('demand_programs_regex is not a valid regular expression');
      err.code = 'CONFIG_INVALID';
      throw err;
    }
  }

  if (cfg.single_section_suffix !== undefined) {
    if (!['NONE', 'A'].includes(cfg.single_section_suffix)) {
      const err = new Error('single_section_suffix must be "NONE" or "A"');
      err.code = 'CONFIG_INVALID';
      throw err;
    }
  }

  if (cfg.allow_tbd_on_submit !== undefined && typeof cfg.allow_tbd_on_submit !== 'boolean') {
    const err = new Error('allow_tbd_on_submit must be a boolean');
    err.code = 'CONFIG_INVALID';
    throw err;
  }

  if (cfg.employment_types !== undefined) {
    if (!Array.isArray(cfg.employment_types) || cfg.employment_types.length === 0) {
      const err = new Error('employment_types must be a non-empty array of strings');
      err.code = 'CONFIG_INVALID';
      throw err;
    }
  }

  if (cfg.strength_filter !== undefined) {
    if (!cfg.strength_filter || !Array.isArray(cfg.strength_filter.active_values) || cfg.strength_filter.active_values.length === 0) {
      const err = new Error('strength_filter.active_values must be a non-empty array of strings');
      err.code = 'CONFIG_INVALID';
      throw err;
    }
  }

  if (cfg.copy_forward_year_shift !== undefined) {
    if (typeof cfg.copy_forward_year_shift !== 'number' || !Number.isInteger(cfg.copy_forward_year_shift)) {
      const err = new Error('copy_forward_year_shift must be an integer');
      err.code = 'CONFIG_INVALID';
      throw err;
    }
  }

  if (cfg.feedback_scale_max !== undefined) {
    if (typeof cfg.feedback_scale_max !== 'number' || cfg.feedback_scale_max <= 0) {
      const err = new Error('feedback_scale_max must be a positive number');
      err.code = 'CONFIG_INVALID';
      throw err;
    }
  }

  if (cfg.feedback_bands !== undefined) {
    if (!cfg.feedback_bands || typeof cfg.feedback_bands !== 'object') {
      const err = new Error('feedback_bands must be an object');
      err.code = 'CONFIG_INVALID';
      throw err;
    }
    const { good, ok } = cfg.feedback_bands;
    if (typeof good !== 'number' || typeof ok !== 'number' || good <= 0 || ok <= 0 || good <= ok) {
      const err = new Error('feedback_bands must contain positive numbers with good > ok');
      err.code = 'CONFIG_INVALID';
      throw err;
    }
  }

  if (cfg.feedback_terms_default !== undefined) {
    if (typeof cfg.feedback_terms_default !== 'number' || !Number.isInteger(cfg.feedback_terms_default) || cfg.feedback_terms_default <= 0) {
      const err = new Error('feedback_terms_default must be a positive integer');
      err.code = 'CONFIG_INVALID';
      throw err;
    }
  }

  if (cfg.section_size_limits !== undefined) {
    if (
      !cfg.section_size_limits ||
      typeof cfg.section_size_limits !== 'object' ||
      typeof cfg.section_size_limits.min !== 'number' ||
      typeof cfg.section_size_limits.max !== 'number' ||
      cfg.section_size_limits.min < 1 ||
      cfg.section_size_limits.max < cfg.section_size_limits.min
    ) {
      const err = new Error('section_size_limits must be an object with valid min and max numbers');
      err.code = 'CONFIG_INVALID';
      throw err;
    }
  }

  if (cfg.default_headroom !== undefined) {
    if (typeof cfg.default_headroom !== 'number' || cfg.default_headroom < 0) {
      const err = new Error('default_headroom must be a non-negative number');
      err.code = 'CONFIG_INVALID';
      throw err;
    }
  }

  if (cfg.generation?.demandCalibration !== undefined) {
    const dc = cfg.generation.demandCalibration;
    if (!dc || typeof dc !== 'object') {
      const err = new Error('generation.demandCalibration must be an object');
      err.code = 'CONFIG_INVALID';
      throw err;
    }
    if (dc.minorK !== undefined && (typeof dc.minorK !== 'number' || dc.minorK < 0)) {
      const err = new Error('generation.demandCalibration.minorK must be a non-negative number');
      err.code = 'CONFIG_INVALID';
      throw err;
    }
    if (dc.uptake !== undefined && (typeof dc.uptake !== 'object' || dc.uptake === null)) {
      const err = new Error('generation.demandCalibration.uptake must be an object');
      err.code = 'CONFIG_INVALID';
      throw err;
    }
  }

  if (cfg.allocation !== undefined) {
    if (!cfg.allocation || typeof cfg.allocation !== 'object') {
      const err = new Error('allocation must be an object');
      err.code = 'CONFIG_INVALID';
      throw err;
    }
    const { batches, attributeRules, excludeCompleted, minTermCredits } = cfg.allocation;
    if (batches !== undefined && !Array.isArray(batches)) {
      const err = new Error('allocation.batches must be an array');
      err.code = 'CONFIG_INVALID';
      throw err;
    }
    if (attributeRules !== undefined) {
      if (!attributeRules || typeof attributeRules !== 'object') {
        const err = new Error('allocation.attributeRules must be an object');
        err.code = 'CONFIG_INVALID';
        throw err;
      }
      if (attributeRules.mandatory !== undefined && !Array.isArray(attributeRules.mandatory)) {
        const err = new Error('allocation.attributeRules.mandatory must be an array');
        err.code = 'CONFIG_INVALID';
        throw err;
      }
      if (attributeRules.elective !== undefined && !Array.isArray(attributeRules.elective)) {
        const err = new Error('allocation.attributeRules.elective must be an array');
        err.code = 'CONFIG_INVALID';
        throw err;
      }
    }
    if (excludeCompleted !== undefined && typeof excludeCompleted !== 'boolean') {
      const err = new Error('allocation.excludeCompleted must be a boolean');
      err.code = 'CONFIG_INVALID';
      throw err;
    }
    if (minTermCredits !== undefined && (typeof minTermCredits !== 'object' || minTermCredits === null)) {
      const err = new Error('allocation.minTermCredits must be an object');
      err.code = 'CONFIG_INVALID';
      throw err;
    }

    if (cfg.allocation.academicYear != null && !isValidAcademicYear(cfg.allocation.academicYear)) {
      const err = new Error('allocation.academicYear must use the exact YYYY-YY format, for example 2025-26');
      err.code = 'CONFIG_INVALID';
      throw err;
    }
  }

  return cfg;
}

/**
 * Extracts start calendar year from academic year string.
 * e.g. 'AY 2027-28' -> 2027, '2027-2028' -> 2027
 * @param {string} ay
 * @returns {number|null}
 */
function academicYearStart(ay) {
  if (!ay) return null;
  const match = String(ay).match(/\b(\d{4})\b/);
  return match ? parseInt(match[1], 10) : null;
}

/**
 * Computes cohort year index (1-based: 1 for 1st year, 2 for 2nd year, etc.)
 * ayStart - batchYear + 1
 * for 'UGLE2026', 2027 -> 2027 - 2026 + 1 = 2
 * for 'UGLE2027/BDES2027', 2027 -> 2027 - 2027 + 1 = 1
 * for 'PGB2026', 2027 -> 2027 - 2026 + 1 = 2
 * @param {string} batch
 * @param {number} ayStart
 * @returns {number|null}
 */
function cohortYearIndex(batch, ayStart) {
  if (!batch || typeof ayStart !== 'number') return null;
  // Match first 4-digit year in batch
  const match = String(batch).match(/\b[A-Za-z]*(\d{4})\b/);
  if (!match) return null;
  const batchYear = parseInt(match[1], 10);
  return ayStart - batchYear + 1;
}

const DEFAULT_PLANNING_CONFIG = {
  generation: {
    demandCohortYears: [2, 3, 4],
    demandPrograms: ['UGLE', 'BDES'],
    copyForwardOtherPrograms: true,
  },
  sectioning: {
    defaultCapacity: 40,
    minTailRatio: 0.75,
    strategy: 'FILL_THEN_REBALANCE',
  },
  faculty: {
    autoAssign: false,
    workloadCredits: 12,
  },
  ownership: {
    priority: ['MANUAL', 'ANNEXURE', 'PRIOR_PLAN'],
  },
  firstYear: {
    source: 'PRIOR_CYCLE',
  },
};

/**
 * Returns a deep copy of the default planning configuration.
 * @returns {object}
 */
function getDefaultPlanningConfig() {
  return JSON.parse(JSON.stringify(DEFAULT_PLANNING_CONFIG));
}

/**
 * Merges a cycle configuration object over the default planning configuration.
 * @param {object} [cycleConfig={}]
 * @returns {object}
 */
function mergePlanningConfig(cycleConfig = {}) {
  const base = getDefaultPlanningConfig();
  if (!cycleConfig || typeof cycleConfig !== 'object') {
    return base;
  }

  return {
    generation: {
      ...base.generation,
      ...(cycleConfig.generation || {}),
    },
    sectioning: {
      ...base.sectioning,
      ...(cycleConfig.sectioning || {}),
    },
    faculty: {
      ...base.faculty,
      ...(cycleConfig.faculty || {}),
    },
    ownership: {
      ...base.ownership,
      ...(cycleConfig.ownership || {}),
    },
    firstYear: {
      ...base.firstYear,
      ...(cycleConfig.firstYear || {}),
    },
  };
}

/**
 * Validates the new planning configuration tree.
 * @param {object} cfg
 * @returns {object}
 */
function validatePlanningConfig(cfg) {
  if (!cfg || typeof cfg !== 'object') {
    const err = new Error('Planning configuration must be a non-null object');
    err.code = 'CONFIG_INVALID';
    throw err;
  }

  if (cfg.sectioning) {
    if (cfg.sectioning.defaultCapacity !== undefined) {
      const cap = cfg.sectioning.defaultCapacity;
      if (typeof cap !== 'number' || !Number.isInteger(cap) || cap < 1 || cap > 1000) {
        const err = new Error('sectioning.defaultCapacity must be an integer between 1 and 1000');
        err.code = 'CONFIG_INVALID';
        throw err;
      }
    }
    if (cfg.sectioning.minTailRatio !== undefined) {
      const ratio = cfg.sectioning.minTailRatio;
      if (typeof ratio !== 'number' || ratio < 0.10 || ratio > 1.00) {
        const err = new Error('sectioning.minTailRatio must be a number between 0.10 and 1.00');
        err.code = 'CONFIG_INVALID';
        throw err;
      }
    }
    if (cfg.sectioning.strategy !== undefined) {
      if (!['FILL_THEN_REBALANCE', 'EVEN'].includes(cfg.sectioning.strategy)) {
        const err = new Error('sectioning.strategy must be "FILL_THEN_REBALANCE" or "EVEN"');
        err.code = 'CONFIG_INVALID';
        throw err;
      }
    }
  }

  if (cfg.generation) {
    if (cfg.generation.demandCohortYears !== undefined) {
      if (
        !Array.isArray(cfg.generation.demandCohortYears) ||
        !cfg.generation.demandCohortYears.every((y) => typeof y === 'number' && Number.isInteger(y))
      ) {
        const err = new Error('generation.demandCohortYears must be an array of integers');
        err.code = 'CONFIG_INVALID';
        throw err;
      }
    }
    if (cfg.generation.demandPrograms !== undefined) {
      if (
        !Array.isArray(cfg.generation.demandPrograms) ||
        !cfg.generation.demandPrograms.every((p) => typeof p === 'string')
      ) {
        const err = new Error('generation.demandPrograms must be an array of strings');
        err.code = 'CONFIG_INVALID';
        throw err;
      }
    }
  }

  return cfg;
}

module.exports = {
  DEFAULT_CONFIG,
  validateConfig,
  isValidAcademicYear,
  normalizeStoredAcademicYear,
  getCycleAcademicYear,
  academicYearStart,
  cohortYearIndex,
  DEFAULT_PLANNING_CONFIG,
  getDefaultPlanningConfig,
  mergePlanningConfig,
  validatePlanningConfig,
};
