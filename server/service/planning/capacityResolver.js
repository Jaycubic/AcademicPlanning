// server/service/planning/capacityResolver.js
'use strict';

/**
 * Resolves section capacity based on established precedence rules.
 * Order:
 * 1. sectionOverride
 * 2. policy where batch === offering.batch && course_code === offering.course_code
 * 3. policy course_code only
 * 4. policy area only (match lower(trim()))
 * 5. annexureCapacity > 0
 * 6. cycle.default_capacity (fallback 40)
 *
 * @param {object} params
 * @param {object} [params.cycle] - cycle object with default_capacity
 * @param {Array<object>} [params.policies] - list of plan_course_policy objects
 * @param {object} [params.offering] - offering object { batch, course_code, area }
 * @param {number} [params.annexureCapacity] - capacity from annexure table
 * @param {number} [params.sectionOverride] - explicit override on section
 * @returns {{ value: number, source: 'SECTION'|'POLICY_BATCH_COURSE'|'POLICY_COURSE'|'POLICY_AREA'|'ANNEXURE'|'CYCLE_DEFAULT' }}
 */
function resolveCapacity({ cycle, policies = [], offering = {}, annexureCapacity, sectionOverride }) {
  // 1. Section override
  if (sectionOverride !== undefined && sectionOverride !== null) {
    const num = Number(sectionOverride);
    if (!isNaN(num) && num > 0) {
      return { value: Math.round(num), source: 'SECTION' };
    }
  }

  const batch = offering.batch ? String(offering.batch).trim() : '';
  const courseCode = offering.course_code ? String(offering.course_code).trim().toUpperCase() : '';
  const areaNorm = offering.area ? String(offering.area).trim().toLowerCase() : '';

  // 2. Policy: batch + course_code
  if (batch && courseCode) {
    const match = policies.find(p =>
      p &&
      p.batch && String(p.batch).trim() === batch &&
      p.course_code && String(p.course_code).trim().toUpperCase() === courseCode &&
      p.capacity !== null && p.capacity !== undefined && Number(p.capacity) > 0
    );
    if (match) {
      return { value: Math.round(Number(match.capacity)), source: 'POLICY_BATCH_COURSE' };
    }
  }

  // 3. Policy: course_code only
  if (courseCode) {
    const match = policies.find(p =>
      p &&
      (!p.batch || String(p.batch).trim() === '') &&
      p.course_code && String(p.course_code).trim().toUpperCase() === courseCode &&
      p.capacity !== null && p.capacity !== undefined && Number(p.capacity) > 0
    );
    if (match) {
      return { value: Math.round(Number(match.capacity)), source: 'POLICY_COURSE' };
    }
  }

  // 4. Policy: area only
  if (areaNorm) {
    const match = policies.find(p =>
      p &&
      (!p.batch || String(p.batch).trim() === '') &&
      (!p.course_code || String(p.course_code).trim() === '') &&
      p.area && String(p.area).trim().toLowerCase() === areaNorm &&
      p.capacity !== null && p.capacity !== undefined && Number(p.capacity) > 0
    );
    if (match) {
      return { value: Math.round(Number(match.capacity)), source: 'POLICY_AREA' };
    }
  }

  // 5. Annexure capacity > 0
  if (annexureCapacity !== undefined && annexureCapacity !== null) {
    const num = Number(annexureCapacity);
    if (!isNaN(num) && num > 0) {
      return { value: Math.round(num), source: 'ANNEXURE' };
    }
  }

  // 6. Cycle default (or 40)
  const cycleCap = cycle && cycle.default_capacity ? Number(cycle.default_capacity) : 40;
  return {
    value: (!isNaN(cycleCap) && cycleCap > 0) ? Math.round(cycleCap) : 40,
    source: 'CYCLE_DEFAULT',
  };
}

module.exports = {
  resolveCapacity,
};
