// server/service/planning/reports/goldenParity.js
'use strict';

const fs = require('fs');
const path = require('path');
const DEFAULT_FIXTURE_PATH = path.join(__dirname, '__fixtures__', 'golden_2027_28.json');

function getDb() {
  const sequelize = require('../../../config/connection');
  const { PlanCycle } = require('../../../models/planning');
  const { getSchoolSummary, getDepartmentSummary } = require('./summaryQueries');
  const { getUniqueCoursesSummary } = require('./uniqueCourses');
  const { getFacultySufficiency } = require('./sufficiency');
  return { sequelize, PlanCycle, getSchoolSummary, getDepartmentSummary, getUniqueCoursesSummary, getFacultySufficiency };
}

/**
 * Loads default golden fixture if none provided.
 * @param {object|null} fixture
 * @returns {object}
 */
function loadFixture(fixture = null) {
  if (fixture && typeof fixture === 'object') return fixture;
  if (fs.existsSync(DEFAULT_FIXTURE_PATH)) {
    return JSON.parse(fs.readFileSync(DEFAULT_FIXTURE_PATH, 'utf8'));
  }
  // Fallback to goldenBaseline.json
  const baselinePath = path.join(__dirname, 'goldenBaseline.json');
  return JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
}

/**
 * Compares two scalar values and returns a check object.
 * @param {number|string} actual
 * @param {number|string} expected
 * @param {string} field
 * @returns {{ name: string, passed: boolean, actual: any, expected: any, diff?: string }}
 */
function compareScalar(actual, expected, field) {
  const passed = actual === expected;
  const result = {
    name: field,
    passed,
    actual,
    expected,
  };
  if (!passed) {
    result.diff = `${field}: expected ${expected}, actual ${actual}`;
  }
  return result;
}

/**
 * Compares sets of rows across specific metric keys.
 * @param {Array<object>} actualRows
 * @param {Array<object>} expectedRows
 * @param {string} keyField - e.g. 'department' or 'school'
 * @param {Array<string>} metricKeys - e.g. ['sections', 'credits']
 * @returns {{ passed: boolean, checks: Array<object>, differences: Array<string> }}
 */
function compareRows(actualRows, expectedRows, keyField, metricKeys) {
  const actualMap = new Map();
  for (const r of actualRows || []) {
    const k = String(r[keyField] || '').trim().toLowerCase();
    actualMap.set(k, r);
  }

  const checks = [];
  const differences = [];

  for (const exp of expectedRows || []) {
    const rawKey = String(exp[keyField] || '').trim();
    const k = rawKey.toLowerCase();
    const act = actualMap.get(k) || {};

    for (const metric of metricKeys) {
      const expVal = exp[metric] != null ? Math.round(Number(exp[metric])) : 0;
      const actVal = act[metric] != null ? Math.round(Number(act[metric])) : 0;
      const passed = actVal === expVal;
      const checkName = `${rawKey} ${metric}`;
      const chk = {
        name: checkName,
        passed,
        actual: actVal,
        expected: expVal,
      };
      if (!passed) {
        const diffMsg = `${rawKey} ${metric} expected ${expVal}, actual ${actVal}`;
        chk.diff = diffMsg;
        differences.push(diffMsg);
      }
      checks.push(chk);
    }
  }

  return {
    passed: differences.length === 0,
    checks,
    differences,
  };
}

/**
 * Compares bucketed distributions (e.g. capacities or section counts per offering).
 * @param {Record<string, number>} actualDist
 * @param {Record<string, number>} expectedDist
 * @param {string} dimensionName
 * @returns {{ passed: boolean, checks: Array<object>, differences: Array<string> }}
 */
function compareDistribution(actualDist, expectedDist, dimensionName = 'Distribution') {
  const checks = [];
  const differences = [];

  const allBuckets = new Set([
    ...Object.keys(expectedDist || {}),
    ...Object.keys(actualDist || {}),
  ]);

  for (const bucket of allBuckets) {
    const expVal = expectedDist && expectedDist[bucket] != null ? Number(expectedDist[bucket]) : 0;
    const actVal = actualDist && actualDist[bucket] != null ? Number(actualDist[bucket]) : 0;
    const passed = expVal === actVal;
    const checkName = `${dimensionName} bucket [${bucket}]`;
    const chk = {
      name: checkName,
      passed,
      actual: actVal,
      expected: expVal,
    };
    if (!passed) {
      const diffMsg = `${dimensionName} bucket [${bucket}] expected ${expVal}, actual ${actVal}`;
      chk.diff = diffMsg;
      differences.push(diffMsg);
    }
    checks.push(chk);
  }

  return {
    passed: differences.length === 0,
    checks,
    differences,
  };
}

/**
 * Builds human-readable parity summary from result.
 * @param {object} result
 * @returns {string}
 */
function buildParitySummary(result) {
  const total = result.checks ? result.checks.length : 0;
  const passed = result.checks ? result.checks.filter(c => c.passed).length : 0;
  const failed = total - passed;
  if (result.passed) {
    return `ALL PARITY CHECKS PASSED: ${passed}/${total} checks verified against golden fixture.`;
  }
  return `PARITY DEFICIT: ${failed}/${total} checks failed against golden reference. Differences:\n` +
    (result.differences || []).map(d => ` - ${d}`).join('\n');
}

/**
 * Compares a plan cycle's structural output against golden reference fixture.
 *
 * @param {number} cycleId
 * @param {object} [fixtureOverride=null]
 * @returns {Promise<object>}
 */
async function compareCycleToGolden(cycleId, fixtureOverride = null) {
  const {
    sequelize,
    PlanCycle,
    getSchoolSummary,
    getDepartmentSummary,
    getUniqueCoursesSummary,
    getFacultySufficiency,
  } = getDb();

  const fixture = loadFixture(fixtureOverride);

  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const err = new Error(`Cycle ${cycleId} not found`);
    err.http = 404;
    err.code = 'CYCLE_NOT_FOUND';
    throw err;
  }

  // 1. Fetch live metrics concurrently
  const [
    schoolSummary,
    deptSummary,
    uniqueSummary,
    sufficiencyRes,
  ] = await Promise.all([
    getSchoolSummary(cycleId),
    getDepartmentSummary(cycleId),
    getUniqueCoursesSummary(cycleId),
    getFacultySufficiency(cycleId),
  ]);

  // 2. Query Offering & Section counts, capacity and count distributions directly
  const countsSql = `
    SELECT
      COUNT(s.id)::int AS section_rows,
      COUNT(DISTINCT s.offering_id)::int AS unique_offerings,
      COUNT(DISTINCT s.course_code)::int AS unique_courses,
      COALESCE(SUM(o.credits), 0)::float8 AS total_credits
    FROM app.plan_section s
    JOIN app.plan_offering o ON o.id = s.offering_id
    WHERE s.cycle_id = :cycleId
      AND s.status = 'ACTIVE'
      AND o.status = 'ACTIVE';
  `;
  const [countsRow] = await sequelize.query(countsSql, {
    replacements: { cycleId: parseInt(cycleId, 10) },
    type: sequelize.QueryTypes.SELECT,
  });

  const liveSectionRows = parseInt(countsRow?.section_rows, 10) || 0;
  const liveUniqueOfferings = parseInt(countsRow?.unique_offerings, 10) || 0;
  const liveUniqueCourses = parseInt(countsRow?.unique_courses, 10) || 0;
  const liveTotalCredits = Math.round(parseFloat(countsRow?.total_credits) || 0);

  // Capacity distribution query
  const capDistSql = `
    SELECT capacity, COUNT(id)::int AS count
    FROM app.plan_section
    WHERE cycle_id = :cycleId AND status = 'ACTIVE'
    GROUP BY capacity;
  `;
  const capDistRows = await sequelize.query(capDistSql, {
    replacements: { cycleId: parseInt(cycleId, 10) },
    type: sequelize.QueryTypes.SELECT,
  });
  const liveCapDist = {};
  for (const r of capDistRows) {
    const capKey = r.capacity != null ? String(r.capacity) : 'null';
    liveCapDist[capKey] = parseInt(r.count, 10) || 0;
  }

  // Section-count per offering distribution query
  const secCountDistSql = `
    SELECT section_count, COUNT(offering_id)::int AS offering_count
    FROM (
      SELECT offering_id, COUNT(id)::int AS section_count
      FROM app.plan_section
      WHERE cycle_id = :cycleId AND status = 'ACTIVE'
      GROUP BY offering_id
    ) sub
    GROUP BY section_count;
  `;
  const secCountDistRows = await sequelize.query(secCountDistSql, {
    replacements: { cycleId: parseInt(cycleId, 10) },
    type: sequelize.QueryTypes.SELECT,
  });
  const liveSecCountDist = {};
  for (const r of secCountDistRows) {
    liveSecCountDist[String(r.section_count)] = parseInt(r.offering_count, 10) || 0;
  }

  const checks = [];
  const differences = [];

  function recordCheck(chk) {
    checks.push(chk);
    if (!chk.passed && chk.diff) {
      differences.push(chk.diff);
    }
  }

  // A. Scalar checks
  recordCheck(compareScalar(liveSectionRows, fixture.section_rows || 1799, 'section_rows'));
  recordCheck(compareScalar(liveUniqueOfferings, fixture.unique_offerings || 1160, 'unique_offerings'));
  recordCheck(compareScalar(liveUniqueCourses, fixture.unique_courses || 909, 'unique_courses'));
  recordCheck(compareScalar(liveTotalCredits, fixture.total_credits || 4537, 'total_credits'));

  // B. School Summary checks
  if (Array.isArray(fixture.school_summary) && fixture.school_summary.length > 0) {
    const schoolRes = compareRows(schoolSummary?.rows || [], fixture.school_summary, 'school', ['sections', 'credits']);
    checks.push(...schoolRes.checks);
    differences.push(...schoolRes.differences);
  }

  // C. Department Summary checks
  if (Array.isArray(fixture.department_summary) && fixture.department_summary.length > 0) {
    const deptRes = compareRows(deptSummary?.rows || [], fixture.department_summary, 'department', ['sections', 'credits']);
    checks.push(...deptRes.checks);
    differences.push(...deptRes.differences);
  }

  // D. Faculty Sufficiency checks
  if (fixture.faculty_sufficiency) {
    const expSuff = fixture.faculty_sufficiency;
    const actRequired = sufficiencyRes?.total?.required != null ? sufficiencyRes.total.required : 0;
    const actStrength = sufficiencyRes?.total?.strength_all != null ? sufficiencyRes.total.strength_all : 0;
    const actSufficiency = actStrength - actRequired;

    if (expSuff.required != null) {
      recordCheck(compareScalar(actRequired, expSuff.required, 'faculty_sufficiency_required'));
    }
    if (expSuff.strength != null) {
      recordCheck(compareScalar(actStrength, expSuff.strength, 'faculty_sufficiency_strength'));
    }
    if (expSuff.sufficiency != null) {
      recordCheck(compareScalar(actSufficiency, expSuff.sufficiency, 'faculty_sufficiency_net'));
    }
  }

  // E. Capacity Distribution checks (if present in fixture)
  if (fixture.capacity_distribution) {
    const capRes = compareDistribution(liveCapDist, fixture.capacity_distribution, 'Capacity');
    checks.push(...capRes.checks);
    differences.push(...capRes.differences);
  }

  // F. Section Count Distribution checks (if present in fixture)
  if (fixture.section_count_distribution) {
    const countRes = compareDistribution(liveSecCountDist, fixture.section_count_distribution, 'SectionCount');
    checks.push(...countRes.checks);
    differences.push(...countRes.differences);
  }

  const passed = differences.length === 0;

  const result = {
    cycle_id: cycleId,
    academic_year: cycle.academic_year,
    passed,
    total_checks: checks.length,
    passed_checks: checks.filter(c => c.passed).length,
    failed_checks: checks.filter(c => !c.passed).length,
    checks,
    differences,
  };

  result.summary = buildParitySummary(result);
  return result;
}

module.exports = {
  compareCycleToGolden,
  compareScalar,
  compareRows,
  compareDistribution,
  buildParitySummary,
  loadFixture,
};
