// server/service/planning/reports/sufficiency.js
'use strict';

const sequelize = require('../../../config/connection');
const { PlanCycle } = require('../../../models/planning');
const Department = require('../../../models/Department');
const { isActiveToken } = require('../activeFlag');
const { buildScopeClause } = require('./summaryQueries');

/**
 * Computes Faculty Sufficiency per department for a planning cycle.
 * Formula:
 *   credits = sum of section-row credits for active sections in department
 *   required = CEIL(credits / workload) per department
 *   strength = COUNT(faculty WHERE department_id = dept.id AND isActiveToken(active))
 *   strength_all = COUNT(faculty in dept)
 *   regular_strength = COUNT(... AND lower(regular_visiting) LIKE 'regular%')
 *   sufficiency = strength - required
 *
 * @param {number} cycleId
 * @param {{ include_empty?: boolean }} opts
 * @param {number[]|null} [scopeDepartmentIds=null]
 * @returns {Promise<{ rows: Array<object>, total: object, meta: object }>}
 */
async function getFacultySufficiency(cycleId, { include_empty = false } = {}, scopeDepartmentIds = null) {
  const cycle = await PlanCycle.findByPk(cycleId);
  const workload = (cycle && cycle.workload_credits_per_faculty) ? cycle.workload_credits_per_faculty : 12;
  const cycleConfig = (cycle && cycle.config) ? cycle.config : {};

  const scope = buildScopeClause(scopeDepartmentIds, 'o');

  // 1. Credits & sections per department from active offerings and sections
  const offeringsSql = `
    SELECT 
      COALESCE(NULLIF(TRIM(o.department), ''), 'Unassigned') AS department,
      o.department_id,
      COALESCE(MAX(NULLIF(TRIM(o.school), '')), 'Unassigned') AS school,
      COUNT(s.id)::int AS sections,
      ROUND(SUM(o.credits)::numeric, 1)::float8 AS credits
    FROM app.plan_section s
    JOIN app.plan_offering o ON o.id = s.offering_id
    WHERE o.cycle_id = :cycleId
      AND o.status = 'ACTIVE'
      AND s.status = 'ACTIVE'
      ${scope.sql}
    GROUP BY COALESCE(NULLIF(TRIM(o.department), ''), 'Unassigned'), o.department_id
    ORDER BY department ASC;
  `;

  const offeringRows = await sequelize.query(offeringsSql, {
    replacements: { cycleId: parseInt(cycleId, 10), ...scope.replacements },
    type: sequelize.QueryTypes.SELECT,
  });

  // 2. Fetch all departments and faculty to resolve strength
  const allDepts = await Department.findAll({ raw: true });
  const deptById = new Map();
  const deptByName = new Map();
  for (const d of allDepts) {
    deptById.set(Number(d.id), d);
    if (d.description) {
      deptByName.set(d.description.trim().toLowerCase(), d);
    }
  }

  // Fetch faculty counts grouped by department_id
  const facultySql = `
    SELECT 
      f.id,
      f.department_id,
      f.active,
      f.regular_visiting
    FROM app.faculty f
  `;
  const facultyRows = await sequelize.query(facultySql, {
    type: sequelize.QueryTypes.SELECT,
  });

  const facultyByDeptId = new Map();
  for (const f of facultyRows) {
    const deptId = f.department_id ? Number(f.department_id) : null;
    if (!deptId) continue;
    if (!facultyByDeptId.has(deptId)) {
      facultyByDeptId.set(deptId, []);
    }
    facultyByDeptId.get(deptId).push(f);
  }

  // Helper to compute strength metrics for a given department ID
  function computeStrength(deptId) {
    if (!deptId || !facultyByDeptId.has(deptId)) {
      return { strength: 0, strength_all: 0, regular_strength: 0 };
    }
    const facList = facultyByDeptId.get(deptId);
    let strength = 0;
    let strength_all = facList.length;
    let regular_strength = 0;

    for (const f of facList) {
      if (isActiveToken(f.active, cycleConfig)) {
        strength++;
      }
      const reg = String(f.regular_visiting || '').trim().toLowerCase();
      if (reg.startsWith('regular')) {
        regular_strength++;
      }
    }

    return { strength, strength_all, regular_strength };
  }

  // Map offering rows by department name
  const rowsMap = new Map();
  for (const r of offeringRows) {
    const deptName = r.department;
    let deptId = r.department_id ? Number(r.department_id) : null;
    if (!deptId && deptByName.has(deptName.toLowerCase())) {
      deptId = deptByName.get(deptName.toLowerCase()).id;
    }

    const { strength, strength_all, regular_strength } = computeStrength(deptId);
    const credits = parseFloat(r.credits) || 0;
    const required = Math.ceil(credits / workload);
    const sufficiency = strength - required;

    rowsMap.set(deptName, {
      department: deptName,
      department_id: deptId,
      school: r.school,
      credits,
      required,
      strength,
      strength_all,
      regular_strength,
      sufficiency,
    });
  }

  // If include_empty is true, include departments that have faculty or are in scope
  if (include_empty) {
    for (const dept of allDepts) {
      const deptId = Number(dept.id);
      if (scopeDepartmentIds && !scopeDepartmentIds.map(Number).includes(deptId)) {
        continue;
      }
      const deptName = dept.description ? dept.description.trim() : `Dept ${dept.id}`;
      if (!rowsMap.has(deptName)) {
        const { strength, strength_all, regular_strength } = computeStrength(deptId);
        if (strength_all > 0 || !scopeDepartmentIds) {
          rowsMap.set(deptName, {
            department: deptName,
            department_id: deptId,
            school: dept.school_id ? 'School ' + dept.school_id : 'Unassigned',
            credits: 0,
            required: 0,
            strength,
            strength_all,
            regular_strength,
            sufficiency: strength,
          });
        }
      }
    }
  }

  const rows = Array.from(rowsMap.values()).sort((a, b) => a.department.localeCompare(b.department));

  let totalCredits = 0;
  let totalRequired = 0;
  let totalStrength = 0;
  let totalStrengthAll = 0;
  let totalRegularStrength = 0;

  for (const row of rows) {
    totalCredits += row.credits;
    totalRequired += row.required; // SUM of per-department values, NOT ceil of total
    totalStrength += row.strength;
    totalStrengthAll += row.strength_all;
    totalRegularStrength += row.regular_strength;
  }

  const totalSufficiency = totalStrength - totalRequired;

  return {
    rows,
    total: {
      credits: Math.round(totalCredits * 10) / 10,
      required: totalRequired,
      strength: totalStrength,
      strength_all: totalStrengthAll,
      regular_strength: totalRegularStrength,
      sufficiency: totalSufficiency,
    },
    meta: {
      workload,
      rule: 'STRENGTH_MINUS_REQUIRED',
    },
  };
}

module.exports = {
  getFacultySufficiency,
};
