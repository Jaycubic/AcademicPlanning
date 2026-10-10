// server/service/planning/generation/generationRules.js
'use strict';

const { getGenerationMode, isDemandCohort } = require('./cohortStrategy');
const { normalizeAttribute } = require('../normalizers');

const ATTRIBUTE_PRIORITY = ['Core', 'Capstone', 'Elective', 'Foundation Core'];

/**
 * Collapses a list of attributes using the CORE_WINS strategy.
 * Returns null if no valid attribute is found.
 *
 * @param {Array<string>} attrs
 * @returns {string|null}
 */
function mergeAttributeValues(attrs = []) {
  if (!Array.isArray(attrs) || attrs.length === 0) {
    return null;
  }

  const normalized = attrs
    .map((a) => normalizeAttribute(a))
    .filter((a) => a && a !== '-');

  if (normalized.length === 0) {
    return null;
  }

  // CORE_WINS priority
  for (const prio of ATTRIBUTE_PRIORITY) {
    if (normalized.includes(prio)) {
      return prio;
    }
  }

  return normalized[0];
}

/**
 * Resolves major attribute for an offering from allocated rows or attribute pairs.
 * @param {Array<{ source_type?: string, t?: string, attribute?: string, a?: string }>} rows
 * @returns {string|null}
 */
function resolveMajorAttribute(rows = []) {
  if (!Array.isArray(rows)) return null;
  const majorAttrs = [];
  for (const r of rows) {
    const src = String(r.source_type || r.t || '').trim().toUpperCase();
    if (src === 'MAJOR' || src === 'SECONDARY_MAJOR') {
      const attr = r.attribute !== undefined ? r.attribute : r.a;
      if (attr) majorAttrs.push(attr);
    }
  }
  return mergeAttributeValues(majorAttrs);
}

/**
 * Resolves minor attribute for an offering from allocated rows or attribute pairs.
 * @param {Array<{ source_type?: string, t?: string, attribute?: string, a?: string }>} rows
 * @returns {string|null}
 */
function resolveMinorAttribute(rows = []) {
  if (!Array.isArray(rows)) return null;
  const minorAttrs = [];
  for (const r of rows) {
    const src = String(r.source_type || r.t || '').trim().toUpperCase();
    if (src === 'MINOR') {
      const attr = r.attribute !== undefined ? r.attribute : r.a;
      if (attr) minorAttrs.push(attr);
    }
  }
  return mergeAttributeValues(minorAttrs);
}

/**
 * Resolves both major and minor attributes.
 * @param {Array} rows
 * @returns {{ majorAttribute: string|null, minorAttribute: string|null }}
 */
function resolveAttributes(rows = []) {
  return {
    majorAttribute: resolveMajorAttribute(rows),
    minorAttribute: resolveMinorAttribute(rows),
  };
}

/**
 * Resolves effective capacity for an offering according to established §10 precedence:
 * 1. cycle-specific batch + course policy
 * 2. course policy (all batches)
 * 3. area policy
 * 4. Annexure capacity (> 0)
 * 5. cycle default capacity (fallback 40)
 *
 * @param {object} params
 * @param {object} [params.cycle]
 * @param {object} [params.offering]
 * @param {Array<object>} [params.policies=[]]
 * @param {number|null} [params.annexureCapacity]
 * @returns {{ capacity: number, source: string }}
 */
function resolveEffectiveCapacity({ cycle = {}, offering = {}, policies = [], annexureCapacity = null } = {}) {
  const batch = String(offering.batch || '').trim();
  const courseCode = String(offering.course_code || offering.courseCode || '').trim().toUpperCase();
  const areaNorm = String(offering.area || '').trim().toLowerCase();

  // 1. Policy: batch + course_code
  if (batch && courseCode) {
    const match = policies.find(
      (p) =>
        p &&
        p.batch &&
        String(p.batch).trim() === batch &&
        p.course_code &&
        String(p.course_code).trim().toUpperCase() === courseCode &&
        p.capacity !== null &&
        p.capacity !== undefined &&
        Number(p.capacity) > 0
    );
    if (match) {
      return { capacity: Math.round(Number(match.capacity)), source: 'POLICY_BATCH_COURSE' };
    }
  }

  // 2. Policy: course_code only
  if (courseCode) {
    const match = policies.find(
      (p) =>
        p &&
        (!p.batch || String(p.batch).trim() === '') &&
        p.course_code &&
        String(p.course_code).trim().toUpperCase() === courseCode &&
        p.capacity !== null &&
        p.capacity !== undefined &&
        Number(p.capacity) > 0
    );
    if (match) {
      return { capacity: Math.round(Number(match.capacity)), source: 'POLICY_COURSE' };
    }
  }

  // 3. Policy: area only
  if (areaNorm) {
    const match = policies.find(
      (p) =>
        p &&
        (!p.batch || String(p.batch).trim() === '') &&
        (!p.course_code || String(p.course_code).trim() === '') &&
        p.area &&
        String(p.area).trim().toLowerCase() === areaNorm &&
        p.capacity !== null &&
        p.capacity !== undefined &&
        Number(p.capacity) > 0
    );
    if (match) {
      return { capacity: Math.round(Number(match.capacity)), source: 'POLICY_AREA' };
    }
  }

  // 4. Annexure capacity (> 0)
  if (annexureCapacity !== null && annexureCapacity !== undefined) {
    const cap = Number(annexureCapacity);
    if (!Number.isNaN(cap) && cap > 0) {
      return { capacity: Math.round(cap), source: 'ANNEXURE' };
    }
  }

  // 5. Cycle default capacity
  const defaultCap = Number(cycle?.default_capacity || cycle?.defaultCapacity || 40);
  return {
    capacity: defaultCap > 0 ? defaultCap : 40,
    source: 'CYCLE_DEFAULT',
  };
}

/**
 * Returns generation mode for a batch in the target academic year.
 * @param {object} params
 * @returns {'DEMAND'|'COPY_FORWARD'|'UNRESOLVED'}
 */
function getGenerationModeForBatch(params) {
  return getGenerationMode(params);
}

/**
 * Checks if a batch should be processed from the demand ledger.
 * @param {object} params
 * @returns {boolean}
 */
function shouldUseDemandLedger(params) {
  return getGenerationMode(params) === 'DEMAND';
}

/**
 * Checks if a batch should be processed from copy-forward.
 * @param {object} params
 * @returns {boolean}
 */
function shouldUseCopyForward(params) {
  return getGenerationMode(params) === 'COPY_FORWARD';
}

/**
 * Determines whether to carry forward section remarks from previous cycle.
 * Default: false.
 * @param {object} [config]
 * @returns {boolean}
 */
function shouldCarryForwardRemark(config = {}) {
  return Boolean(config?.copy_forward?.remarks || config?.copyForwardRemarks || false);
}

/**
 * Core Architecture Rule (§2 Rule 3, §13):
 * Standard generation NEVER creates faculty rows.
 * @returns {boolean} always false
 */
function shouldCreateFacultyRows() {
  return false;
}

/**
 * Checks whether generation should be blocked based on fatal blockers.
 * @param {object} params
 * @param {Array} params.blockers
 * @returns {boolean}
 */
function shouldBlockGeneration({ blockers = [] } = {}) {
  return Array.isArray(blockers) && blockers.length > 0;
}

module.exports = {
  mergeAttributeValues,
  resolveMajorAttribute,
  resolveMinorAttribute,
  resolveAttributes,
  resolveEffectiveCapacity,
  getGenerationModeForBatch,
  shouldUseDemandLedger,
  shouldUseCopyForward,
  shouldCarryForwardRemark,
  shouldCreateFacultyRows,
  shouldBlockGeneration,
};
