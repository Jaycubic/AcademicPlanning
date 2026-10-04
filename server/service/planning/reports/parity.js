// server/service/planning/reports/parity.js
'use strict';

const fs = require('fs');
const path = require('path');
const sequelize = require('../../../config/connection');
const { PlanCycle } = require('../../../models/planning');
const { normalizeSemester } = require('../normalizers');
const { shiftBatchYears } = require('../yearShift');
const { getSchoolSummary, getDepartmentSummary } = require('./summaryQueries');
const { getUniqueCoursesSummary } = require('./uniqueCourses');
const { getFacultySufficiency } = require('./sufficiency');

const goldenBaseline = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'goldenBaseline.json'), 'utf8')
);

/**
 * Computes golden baseline acceptance checks for a baseline cycle.
 *
 * @param {number} cycleId
 * @returns {Promise<object>}
 */
async function getParityGolden(cycleId) {
  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const err = new Error('Cycle not found');
    err.http = 404;
    err.code = 'CYCLE_NOT_FOUND';
    throw err;
  }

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

  // Distinct PF names (incl. TBD)
  const pfSql = `
    SELECT DISTINCT 
      CASE 
        WHEN sf.is_tbd = true THEN 'TBD'
        WHEN f.name IS NOT NULL AND TRIM(f.name) != '' THEN TRIM(f.name)
        WHEN sf.faculty_name_raw IS NOT NULL AND TRIM(sf.faculty_name_raw) != '' THEN TRIM(sf.faculty_name_raw)
        ELSE 'UNASSIGNED'
      END AS pf_name
    FROM app.plan_section s
    JOIN app.plan_offering o ON o.id = s.offering_id
    LEFT JOIN app.plan_section_faculty sf ON sf.section_pk = s.id AND sf.role = 'PRIMARY'
    LEFT JOIN app.faculty f ON f.id = sf.faculty_id
    WHERE s.cycle_id = :cycleId
      AND s.status = 'ACTIVE'
      AND o.status = 'ACTIVE';
  `;
  const pfRows = await sequelize.query(pfSql, {
    replacements: { cycleId: parseInt(cycleId, 10) },
    type: sequelize.QueryTypes.SELECT,
  });
  const distinctPfCount = pfRows.filter(r => r.pf_name && r.pf_name !== 'UNASSIGNED').length;

  // Rows without section ID
  const noSidSql = `
    SELECT COUNT(s.id)::int AS count
    FROM app.plan_section s
    JOIN app.plan_offering o ON o.id = s.offering_id
    WHERE s.cycle_id = :cycleId
      AND s.status = 'ACTIVE'
      AND o.status = 'ACTIVE'
      AND (s.section_id IS NULL OR TRIM(s.section_id) = '');
  `;
  const [noSidRes] = await sequelize.query(noSidSql, {
    replacements: { cycleId: parseInt(cycleId, 10) },
    type: sequelize.QueryTypes.SELECT,
  });
  const rowsWithoutSectionId = parseInt(noSidRes?.count, 10) || 0;

  const checks = [];

  function addCheck(group, key, label, expected, actual) {
    const pass = expected === actual;
    checks.push({
      group,
      key,
      label,
      expected,
      actual,
      pass,
    });
  }

  // 1. Totals
  addCheck('Totals', 'total_sections', 'Total Active Sections', goldenBaseline.total_sections, schoolSummary.total.sections);
  addCheck('Totals', 'total_credits', 'Total Credits (Active Sections)', goldenBaseline.total_credits, Math.round(schoolSummary.total.credits));
  addCheck('Totals', 'unique_courses', 'Unique Course Codes', goldenBaseline.unique_courses, uniqueSummary.total.courses);
  addCheck('Totals', 'unique_credits', 'Unique Course Credits', goldenBaseline.unique_credits, Math.round(uniqueSummary.total.credits));

  // 2. By School
  const schoolMap = new Map();
  for (const r of schoolSummary.rows) {
    schoolMap.set(r.school.toLowerCase(), r);
  }
  for (const [schName, exp] of Object.entries(goldenBaseline.by_school)) {
    const act = schoolMap.get(schName.toLowerCase()) || { sections: 0, credits: 0 };
    addCheck('By School', `school_${schName}_sections`, `${schName} Sections`, exp.sections, act.sections);
    addCheck('By School', `school_${schName}_credits`, `${schName} Credits`, exp.credits, Math.round(act.credits));
  }

  // 3. By Department
  const deptMap = new Map();
  for (const r of deptSummary.rows) {
    deptMap.set(r.department.toLowerCase(), r);
  }
  for (const [deptName, exp] of Object.entries(goldenBaseline.by_department)) {
    const act = deptMap.get(deptName.toLowerCase()) || { sections: 0, credits: 0 };
    addCheck('By Department', `dept_${deptName}_sections`, `${deptName} Sections`, exp.sections, act.sections);
    addCheck('By Department', `dept_${deptName}_credits`, `${deptName} Credits`, exp.credits, Math.round(act.credits));
  }

  // 4. Unique By Department
  const uniqDeptMap = new Map();
  for (const r of uniqueSummary.rows) {
    uniqDeptMap.set(r.department.toLowerCase(), r);
  }
  for (const [deptName, exp] of Object.entries(goldenBaseline.unique_by_department)) {
    const act = uniqDeptMap.get(deptName.toLowerCase()) || { courses: 0, credits: 0 };
    addCheck('Unique by Department', `uniq_dept_${deptName}_courses`, `${deptName} Unique Courses`, exp.courses, act.courses);
    addCheck('Unique by Department', `uniq_dept_${deptName}_credits`, `${deptName} Unique Credits`, exp.credits, Math.round(act.credits));
  }

  // 5. Faculty & Sections metadata
  addCheck('Faculty & Meta', 'faculty_required_total', 'Faculty Required Total', goldenBaseline.faculty_required_total, sufficiencyRes.total.required);
  addCheck('Faculty & Meta', 'faculty_strength_total', 'Faculty Strength Total', goldenBaseline.faculty_strength_total, sufficiencyRes.total.strength_all);
  addCheck('Faculty & Meta', 'distinct_pf_names', 'Distinct Primary Faculty Names', goldenBaseline.distinct_pf_names, distinctPfCount);
  addCheck('Faculty & Meta', 'rows_without_section_id', 'Rows Without Section ID', goldenBaseline.rows_without_section_id, rowsWithoutSectionId);

  const passedChecks = checks.filter(c => c.pass).length;
  const totalChecks = checks.length;
  const allPass = passedChecks === totalChecks;

  return {
    is_baseline: true,
    pass: allPass,
    total_checks: totalChecks,
    passed_checks: passedChecks,
    checks,
  };
}

/**
 * Compares current cycle against baseline cycle with optional batch shift.
 * Key: (batch, semester_canon, course_code)
 *
 * @param {number} cycleId
 * @param {number} againstCycleId
 * @param {object} opts
 * @param {string} [opts.category]
 * @param {number} [opts.page=1]
 * @param {number} [opts.limit=50]
 * @param {number} [opts.batch_year_shift=0]
 * @returns {Promise<object>}
 */
async function getParityDiff(cycleId, againstCycleId, opts = {}) {
  const {
    category = null,
    page = 1,
    limit = 50,
    batch_year_shift = 0,
  } = opts;

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(500, Math.max(1, parseInt(limit, 10) || 50));
  const offset = (pageNum - 1) * limitNum;
  const shiftDelta = parseInt(batch_year_shift, 10) || 0;

  // Query section aggregates for baseline (against)
  const baseSql = `
    SELECT 
      s.batch,
      s.semester,
      s.course_code,
      MAX(o.course_title) AS course_title,
      COUNT(s.id)::int AS sections,
      COALESCE(SUM(s.capacity), 0)::int AS capacity_total
    FROM app.plan_section s
    JOIN app.plan_offering o ON o.id = s.offering_id
    WHERE s.cycle_id = :againstCycleId
      AND s.status = 'ACTIVE'
      AND o.status = 'ACTIVE'
    GROUP BY s.batch, s.semester, s.course_code;
  `;
  const baseRows = await sequelize.query(baseSql, {
    replacements: { againstCycleId: parseInt(againstCycleId, 10) },
    type: sequelize.QueryTypes.SELECT,
  });

  // Query section aggregates for current cycle
  const curSql = `
    SELECT 
      s.batch,
      s.semester,
      s.course_code,
      MAX(o.course_title) AS course_title,
      COUNT(s.id)::int AS sections,
      COALESCE(SUM(s.capacity), 0)::int AS capacity_total
    FROM app.plan_section s
    JOIN app.plan_offering o ON o.id = s.offering_id
    WHERE s.cycle_id = :cycleId
      AND s.status = 'ACTIVE'
      AND o.status = 'ACTIVE'
    GROUP BY s.batch, s.semester, s.course_code;
  `;
  const curRows = await sequelize.query(curSql, {
    replacements: { cycleId: parseInt(cycleId, 10) },
    type: sequelize.QueryTypes.SELECT,
  });

  // Build baseline key map: key -> { sections, capacity, course_title, batch, semester, course_code }
  const baseMap = new Map();
  for (const r of baseRows) {
    const semCanon = normalizeSemester(r.semester).label || r.semester;
    const key = `${r.batch}:::${semCanon}:::${r.course_code}`;
    baseMap.set(key, {
      batch: r.batch,
      semester: semCanon,
      course_code: r.course_code,
      course_title: r.course_title,
      sections: parseInt(r.sections, 10) || 0,
      capacity: parseInt(r.capacity_total, 10) || 0,
    });
  }

  // Build current cycle key map (with batch_year_shift applied)
  const curMap = new Map();
  for (const r of curRows) {
    const shiftedBatch = shiftDelta !== 0 ? shiftBatchYears(r.batch, shiftDelta) : r.batch;
    const semCanon = normalizeSemester(r.semester).label || r.semester;
    const key = `${shiftedBatch}:::${semCanon}:::${r.course_code}`;
    curMap.set(key, {
      batch: shiftedBatch,
      original_batch: r.batch,
      semester: semCanon,
      course_code: r.course_code,
      course_title: r.course_title,
      sections: parseInt(r.sections, 10) || 0,
      capacity: parseInt(r.capacity_total, 10) || 0,
    });
  }

  const allKeys = new Set([...baseMap.keys(), ...curMap.keys()]);
  const diffRows = [];

  let countOnlyInCycle = 0;
  let countOnlyInBase = 0;
  let countSectionDiff = 0;
  let countCapacityDiff = 0;
  let countSame = 0;

  for (const key of allKeys) {
    const base = baseMap.get(key);
    const cur = curMap.get(key);

    let cat = 'SAME';
    if (!base && cur) {
      cat = 'ONLY_IN_CYCLE';
      countOnlyInCycle++;
    } else if (base && !cur) {
      cat = 'ONLY_IN_BASELINE';
      countOnlyInBase++;
    } else if (base.sections !== cur.sections) {
      cat = 'SECTION_COUNT_DIFF';
      countSectionDiff++;
    } else if (base.capacity !== cur.capacity) {
      cat = 'CAPACITY_DIFF';
      countCapacityDiff++;
    } else {
      cat = 'SAME';
      countSame++;
    }

    const item = {
      batch: cur?.batch || base?.batch,
      semester: cur?.semester || base?.semester,
      course_code: cur?.course_code || base?.course_code,
      course_title: cur?.course_title || base?.course_title,
      base: base ? { sections: base.sections, capacity: base.capacity } : null,
      cur: cur ? { sections: cur.sections, capacity: cur.capacity } : null,
      category: cat,
    };

    diffRows.push(item);
  }

  // Filter by category if requested
  let filteredRows = diffRows;
  if (category && category.trim()) {
    const catUpper = category.trim().toUpperCase();
    filteredRows = diffRows.filter(r => r.category === catUpper);
  }

  // Sort rows: diffs first, then by batch, semester, course_code
  const catPriority = {
    ONLY_IN_CYCLE: 1,
    ONLY_IN_BASELINE: 2,
    SECTION_COUNT_DIFF: 3,
    CAPACITY_DIFF: 4,
    SAME: 5,
  };
  filteredRows.sort((a, b) => {
    const pA = catPriority[a.category] || 99;
    const pB = catPriority[b.category] || 99;
    if (pA !== pB) return pA - pB;
    if (a.batch !== b.batch) return (a.batch || '').localeCompare(b.batch || '');
    if (a.semester !== b.semester) return (a.semester || '').localeCompare(b.semester || '');
    return (a.course_code || '').localeCompare(b.course_code || '');
  });

  const total = filteredRows.length;
  const pagedRows = filteredRows.slice(offset, offset + limitNum);

  return {
    summary: {
      only_in_cycle: countOnlyInCycle,
      only_in_baseline: countOnlyInBase,
      section_count_diff: countSectionDiff,
      capacity_diff: countCapacityDiff,
      same: countSame,
      total_keys: allKeys.size,
    },
    rows: pagedRows,
    meta: {
      total,
      page: pageNum,
      limit: limitNum,
      total_pages: Math.ceil(total / limitNum) || 1,
      batch_year_shift: shiftDelta,
    },
  };
}

module.exports = {
  getParityGolden,
  getParityDiff,
  goldenBaseline,
};
