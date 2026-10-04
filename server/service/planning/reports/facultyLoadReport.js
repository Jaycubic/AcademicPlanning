// server/service/planning/reports/facultyLoadReport.js
'use strict';

const sequelize = require('../../../config/connection');
const { PlanCycle } = require('../../../models/planning');
const { plannedLoad } = require('../facultyLoad');
const { buildScopeClause } = require('./summaryQueries');

/**
 * Returns faculty load report for a cycle.
 *
 * @param {number} cycleId
 * @param {object} opts
 * @param {number} [opts.page=1]
 * @param {number} [opts.limit=50]
 * @param {string} [opts.q='']
 * @param {number|string} [opts.department_id]
 * @param {boolean} [opts.over_only=false]
 * @param {number[]|null} [scopeDepartmentIds=null]
 * @returns {Promise<{ rows: Array<object>, total: number, page: number, limit: number, total_pages: number, meta: object }>}
 */
async function getFacultyLoadReport(cycleId, opts = {}, scopeDepartmentIds = null) {
  const {
    page = 1,
    limit = 50,
    q = '',
    department_id = null,
    over_only = false,
  } = opts;

  const cycle = await PlanCycle.findByPk(cycleId);
  const defaultWorkload = (cycle && cycle.workload_credits_per_faculty) ? cycle.workload_credits_per_faculty : 12;

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(500, Math.max(1, parseInt(limit, 10) || 50));
  const offset = (pageNum - 1) * limitNum;

  const scope = buildScopeClause(scopeDepartmentIds, 'o');

  // 1. Compute meta.unassigned (scoped)
  const unassignedSql = `
    SELECT 
      s.id AS section_pk,
      o.credits::float8 AS offering_credits,
      (
        SELECT sf.is_tbd 
        FROM app.plan_section_faculty sf 
        WHERE sf.section_pk = s.id AND sf.role = 'PRIMARY' 
        LIMIT 1
      ) AS primary_is_tbd,
      (
        SELECT sf.faculty_id 
        FROM app.plan_section_faculty sf 
        WHERE sf.section_pk = s.id AND sf.role = 'PRIMARY' 
        LIMIT 1
      ) AS primary_faculty_id,
      (
        SELECT sf.faculty_name_raw 
        FROM app.plan_section_faculty sf 
        WHERE sf.section_pk = s.id AND sf.role = 'PRIMARY' 
        LIMIT 1
      ) AS primary_name_raw,
      EXISTS (
        SELECT 1 FROM app.plan_section_faculty sf 
        WHERE sf.section_pk = s.id AND sf.role = 'PRIMARY'
      ) AS has_primary
    FROM app.plan_section s
    JOIN app.plan_offering o ON o.id = s.offering_id
    WHERE s.cycle_id = :cycleId
      AND s.status = 'ACTIVE'
      AND o.status = 'ACTIVE'
      ${scope.sql};
  `;

  const unassignedRows = await sequelize.query(unassignedSql, {
    replacements: { cycleId: parseInt(cycleId, 10), ...scope.replacements },
    type: sequelize.QueryTypes.SELECT,
  });

  let tbdSections = 0;
  let tbdCredits = 0;
  let missingSections = 0;
  let missingCredits = 0;
  const unlinkedNamesSet = new Set();

  for (const row of unassignedRows) {
    const cred = parseFloat(row.offering_credits) || 0;
    if (!row.has_primary) {
      missingSections++;
      missingCredits += cred;
    } else if (row.primary_is_tbd) {
      tbdSections++;
      tbdCredits += cred;
    } else if (!row.primary_faculty_id) {
      // Unlinked name
      if (row.primary_name_raw && row.primary_name_raw.trim()) {
        unlinkedNamesSet.add(row.primary_name_raw.trim());
      }
    }
  }

  // 2. Find all distinct faculty assigned in this cycle
  // If department_id is given, we filter to faculty who teach in sections of that department,
  // but their planned credits are calculated across the whole cycle.
  const deptFilterSql = department_id
    ? ' AND o.department_id = :filterDeptId'
    : '';
  const filterDeptReplacements = department_id
    ? { filterDeptId: Number(department_id) }
    : {};

  const assignedFacultySql = `
    SELECT DISTINCT 
      sf.faculty_id,
      f.name,
      d.description AS department,
      sf.employment_type,
      COALESCE(f.workload, :defaultWorkload)::int AS workload,
      COUNT(DISTINCT s.id)::int AS sections
    FROM app.plan_section_faculty sf
    JOIN app.plan_section s ON s.id = sf.section_pk
    JOIN app.plan_offering o ON o.id = s.offering_id
    JOIN app.faculty f ON f.id = sf.faculty_id
    LEFT JOIN app.department d ON d.id = f.department_id
    WHERE s.cycle_id = :cycleId
      AND s.status = 'ACTIVE'
      AND o.status = 'ACTIVE'
      AND sf.faculty_id IS NOT NULL
      ${deptFilterSql}
      ${scope.sql}
    GROUP BY sf.faculty_id, f.name, d.description, sf.employment_type, f.workload;
  `;

  const assignedFaculty = await sequelize.query(assignedFacultySql, {
    replacements: {
      cycleId: parseInt(cycleId, 10),
      defaultWorkload,
      ...filterDeptReplacements,
      ...scope.replacements,
    },
    type: sequelize.QueryTypes.SELECT,
  });

  const facultyIds = assignedFaculty.map(af => Number(af.faculty_id));

  // Compute planned load across whole cycle using plannedLoad
  const plannedMap = await plannedLoad(cycleId, facultyIds);

  // If department_id was given, also compute planned_in_department
  let deptPlannedMap = new Map();
  if (department_id) {
    const deptLoadSql = `
      SELECT 
        sf.faculty_id,
        SUM(COALESCE(sf.credits, 0))::float8 AS dept_planned
      FROM app.plan_section_faculty sf
      JOIN app.plan_section s ON s.id = sf.section_pk
      JOIN app.plan_offering o ON o.id = s.offering_id
      WHERE s.cycle_id = :cycleId
        AND s.status = 'ACTIVE'
        AND o.status = 'ACTIVE'
        AND o.department_id = :filterDeptId
        AND sf.faculty_id = ANY(:facultyIds)
      GROUP BY sf.faculty_id;
    `;
    if (facultyIds.length > 0) {
      const deptRows = await sequelize.query(deptLoadSql, {
        replacements: {
          cycleId: parseInt(cycleId, 10),
          filterDeptId: Number(department_id),
          facultyIds,
        },
        type: sequelize.QueryTypes.SELECT,
      });
      for (const dr of deptRows) {
        deptPlannedMap.set(Number(dr.faculty_id), parseFloat(dr.dept_planned) || 0);
      }
    }
  }

  // Combine and calculate delta
  let rows = assignedFaculty.map(af => {
    const facId = Number(af.faculty_id);
    const planned = plannedMap.get(facId) || 0;
    const workload = Number(af.workload) || defaultWorkload;
    const delta = Math.round((planned - workload) * 10) / 10;
    const over = delta > 0;

    const rowObj = {
      faculty_id: facId,
      name: af.name,
      department: af.department || 'Unassigned',
      employment_type: af.employment_type || null,
      workload,
      planned: Math.round(planned * 10) / 10,
      delta,
      over,
      sections: parseInt(af.sections, 10) || 0,
    };

    if (department_id) {
      rowObj.planned_in_department = Math.round((deptPlannedMap.get(facId) || 0) * 10) / 10;
    }

    return rowObj;
  });

  // Filter search q
  if (q && q.trim()) {
    const term = q.trim().toLowerCase();
    rows = rows.filter(r => r.name && r.name.toLowerCase().includes(term));
  }

  // Filter over_only
  if (over_only === true || over_only === 'true' || over_only === 1) {
    rows = rows.filter(r => r.over);
  }

  // Sort by delta DESC, then name ASC
  rows.sort((a, b) => b.delta - a.delta || a.name.localeCompare(b.name));

  const total = rows.length;
  const pagedRows = rows.slice(offset, offset + limitNum);

  return {
    rows: pagedRows,
    total,
    page: pageNum,
    limit: limitNum,
    total_pages: Math.ceil(total / limitNum) || 1,
    meta: {
      unassigned: {
        tbd_sections: tbdSections,
        tbd_credits: Math.round(tbdCredits * 10) / 10,
        missing_sections: missingSections,
        missing_credits: Math.round(missingCredits * 10) / 10,
        unlinked_names: Array.from(unlinkedNamesSet),
      },
    },
  };
}

module.exports = {
  getFacultyLoadReport,
};
