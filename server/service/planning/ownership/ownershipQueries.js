// server/service/planning/ownership/ownershipQueries.js
'use strict';

const { QueryTypes } = require('sequelize');
const sequelize = require('../../../config/connection');
const { deriveAll, buildMasterLookups } = require('./ownerDeriver');
const { normName } = require('./nameNorm');
const { getCycleAcademicYear } = require('../planningConfig');

/**
 * Load all master tables and aliases needed for ownership resolution.
 * @param {object} [transaction]
 * @returns {Promise<object>} { departments, schools, areas, aliases, overrides }
 */
async function loadMasters(transaction = null) {
  const departments = await sequelize.query(
    `SELECT id, description, school_id FROM app.department ORDER BY id ASC`,
    { type: QueryTypes.SELECT, transaction }
  );

  const schools = await sequelize.query(
    `SELECT id, code, description FROM app.school ORDER BY id ASC`,
    { type: QueryTypes.SELECT, transaction }
  );

  const areas = await sequelize.query(
    `SELECT id, name, department_id FROM app.area ORDER BY id ASC`,
    { type: QueryTypes.SELECT, transaction }
  );

  let faculty = [];
  try {
    faculty = await sequelize.query(
      `SELECT id, school_id, department_id, area_id FROM app.faculty ORDER BY id ASC`,
      { type: QueryTypes.SELECT, transaction }
    );
  } catch (err) {
    faculty = [];
  }

  let aliases = [];
  try {
    aliases = await sequelize.query(
      `SELECT id, kind, alias_norm, raw_example, target_id FROM app.plan_master_alias ORDER BY id ASC`,
      { type: QueryTypes.SELECT, transaction }
    );
  } catch (err) {
    // If migration 005 has not been executed yet by the user, return empty array gracefully
    aliases = [];
  }

  let overrides = [];
  try {
    overrides = await sequelize.query(
      `SELECT course_code, department_id, school_id, area_id, area, department, school, source
       FROM app.plan_course_owner
       WHERE upper(source) = 'MANUAL'`,
      { type: QueryTypes.SELECT, transaction }
    );
  } catch (err) {
    overrides = [];
  }

  return {
    departments,
    schools,
    areas,
    faculty,
    aliases,
    overrides,
  };
}

/**
 * Load aggregated Annexure rows grouped by (course_code, department, area, batch, academic_year).
 * @param {object} [filter]
 * @param {string} [filter.academic_year]
 * @param {Array<string>} [filter.course_codes]
 * @param {object} [transaction]
 * @returns {Promise<Array<object>>}
 */
async function loadAnnexureRows(filter = {}, transaction = null) {
  const whereClauses = [];
  const replacements = {};

  if (filter.course_codes && filter.course_codes.length > 0) {
    whereClauses.push(`upper(course_code) IN (:course_codes)`);
    replacements.course_codes = filter.course_codes.map(c => String(c).trim().toUpperCase());
  }

  const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

  const rows = await sequelize.query(
    `SELECT upper(trim(course_code)) AS course_code,
            trim(department)         AS department,
            trim(area)               AS area,
            trim(batch)              AS batch,
            trim(academic_year)      AS academic_year,
            COUNT(*)                 AS rows
     FROM app.annexure
     ${whereSql}
     GROUP BY upper(trim(course_code)), trim(department), trim(area), trim(batch), trim(academic_year)`,
    {
      replacements,
      type: QueryTypes.SELECT,
      transaction,
    }
  );

  return rows;
}

/**
 * Builds derived ownership Map for an entire cycle or filtered course codes.
 *
 * @param {string} prefer_ay
 * @param {object} [options]
 * @param {Array<string>} [options.course_codes]
 * @param {object} [options.transaction]
 * @returns {Promise<Map<string, object>>}
 */
async function getDerivedOwnershipMap(prefer_ay, options = {}) {
  const masters = await loadMasters(options.transaction);
  const annexureRows = await loadAnnexureRows(
    { course_codes: options.course_codes },
    options.transaction
  );

  return deriveAll(annexureRows, masters, {
    prefer_ay,
  });
}

/**
 * Computes ownership summary according to Phase 13 §4.6.
 *
 * @param {object} cycle
 * @param {object} [options]
 * @returns {Promise<object>}
 */
async function getOwnershipSummary(cycle, options = {}) {
  const prefer_ay = getCycleAcademicYear(cycle);

  // Find offerings of this cycle to determine course codes
  const cycleOfferings = await sequelize.query(
    `SELECT DISTINCT upper(trim(course_code)) AS course_code
     FROM app.plan_offering
     WHERE cycle_id = :cycleId AND status = 'ACTIVE'`,
    {
      replacements: { cycleId: cycle.id },
      type: QueryTypes.SELECT,
      transaction: options.transaction,
    }
  );

  const offeringCodes = cycleOfferings.map(o => o.course_code).filter(Boolean);
  const masters = await loadMasters(options.transaction);

  // If offerings exist, derive for all codes or offering codes;
  // If no offerings yet, derive for all codes in the prefer_ay annexure.
  const annexureRows = await loadAnnexureRows({}, options.transaction);
  const derivedMap = deriveAll(annexureRows, masters, { prefer_ay });

  // Determine relevant codes: if offerings exist, restrict to offering codes; else all derived codes
  let targetCodes = offeringCodes;
  if (targetCodes.length === 0) {
    targetCodes = Array.from(derivedMap.keys());
  }

  const by_method = {
    ANNEXURE_UNIQUE: 0,
    ANNEXURE_PREFIX: 0,
    ANNEXURE_MAJORITY: 0,
    MANUAL: 0,
    PRIOR_PLAN: 0,
  };

  let ambiguous = 0;
  let unresolved = 0;
  let overrides = 0;

  const lookups = buildMasterLookups(masters);
  const unmappedDeptMap = new Map(); // normText -> { rawText, courseSet }
  const unmappedAreaMap = new Map(); // normText -> { rawText, courseSet }

  for (const code of targetCodes) {
    const item = derivedMap.get(code);
    if (!item) {
      unresolved++;
      continue;
    }

    if (item.method && by_method[item.method] !== undefined) {
      by_method[item.method]++;
    }

    if (item.method === 'MANUAL') {
      overrides++;
    }

    if (item.ambiguous) {
      ambiguous++;
    }

    if (item.unresolved) {
      unresolved++;
    }

    // Inspect candidates for unmapped department or area names
    for (const cand of (item.candidates || [])) {
      const normD = normName(cand.department_text);
      if (normD && !cand.department_id) {
        if (!unmappedDeptMap.has(normD)) {
          unmappedDeptMap.set(normD, { text: cand.department_text, courses: new Set() });
        }
        unmappedDeptMap.get(normD).courses.add(code);
      }

      const normA = normName(cand.area_text);
      if (normA && !cand.area_id && !lookups.areaByName.has(normA) && !lookups.areaAliases.has(normA)) {
        if (!unmappedAreaMap.has(normA)) {
          unmappedAreaMap.set(normA, { text: cand.area_text, courses: new Set() });
        }
        unmappedAreaMap.get(normA).courses.add(code);
      }
    }
  }

  const unmapped_names = [];
  for (const [norm, data] of unmappedDeptMap.entries()) {
    unmapped_names.push({
      kind: 'DEPARTMENT',
      text: data.text,
      norm,
      courses: data.courses.size,
    });
  }
  for (const [norm, data] of unmappedAreaMap.entries()) {
    unmapped_names.push({
      kind: 'AREA',
      text: data.text,
      norm,
      courses: data.courses.size,
    });
  }

  unmapped_names.sort((a, b) => b.courses - a.courses);

  return {
    total_courses: targetCodes.length,
    by_method,
    ambiguous,
    unresolved,
    overrides,
    unmapped_names,
  };
}

module.exports = {
  loadMasters,
  loadAnnexureRows,
  getDerivedOwnershipMap,
  getOwnershipSummary,
};
