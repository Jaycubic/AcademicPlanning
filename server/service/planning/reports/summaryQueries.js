// server/service/planning/reports/summaryQueries.js
'use strict';

const sequelize = require('../../../config/connection');

/**
 * Builds scope filter SQL and replacements for queries joining on app.plan_offering o.
 * @param {number[]|null} scopeDepartmentIds
 * @param {string} [alias='o']
 * @returns {{ sql: string, replacements: object }}
 */
function buildScopeClause(scopeDepartmentIds, alias = 'o') {
  if (scopeDepartmentIds === null || scopeDepartmentIds === undefined) {
    return { sql: '', replacements: {} };
  }
  const ids = Array.isArray(scopeDepartmentIds)
    ? scopeDepartmentIds.map(Number).filter(id => !isNaN(id))
    : [];
  if (ids.length === 0) {
    return { sql: ' AND FALSE', replacements: {} };
  }
  return {
    sql: ` AND ${alias}.department_id = ANY(:scopeDepartmentIds)`,
    replacements: { scopeDepartmentIds: ids },
  };
}

/**
 * Aggregates section rows and credits by School.
 * Golden for baseline: Business 464/1157 · Communication 264/644 · CDS 105/315 · Design,Art&Perf 209/523 · Liberal Ed 757/1898 · total 1799/4537.
 *
 * @param {number} cycleId
 * @param {number[]|null} [scopeDepartmentIds=null]
 * @returns {Promise<{ rows: Array<{ school: string, sections: number, credits: number }>, total: { sections: number, credits: number } }>}
 */
async function getSchoolSummary(cycleId, scopeDepartmentIds = null) {
  const scope = buildScopeClause(scopeDepartmentIds, 'o');
  const sql = `
    SELECT 
      COALESCE(NULLIF(TRIM(o.school), ''), 'Unassigned') AS school,
      COUNT(s.id)::int AS sections,
      ROUND(SUM(o.credits)::numeric, 1)::float8 AS credits
    FROM app.plan_section s
    JOIN app.plan_offering o ON o.id = s.offering_id
    WHERE o.cycle_id = :cycleId
      AND o.status = 'ACTIVE'
      AND s.status = 'ACTIVE'
      ${scope.sql}
    GROUP BY COALESCE(NULLIF(TRIM(o.school), ''), 'Unassigned')
    ORDER BY school ASC
  `;

  const rows = await sequelize.query(sql, {
    replacements: { cycleId: parseInt(cycleId, 10), ...scope.replacements },
    type: sequelize.QueryTypes.SELECT,
  });

  let totalSections = 0;
  let totalCredits = 0;
  const formattedRows = rows.map(r => {
    const sections = parseInt(r.sections, 10) || 0;
    const credits = parseFloat(r.credits) || 0;
    totalSections += sections;
    totalCredits += credits;
    return {
      school: r.school,
      sections,
      credits,
    };
  });

  return {
    rows: formattedRows,
    total: {
      sections: totalSections,
      credits: Math.round(totalCredits * 10) / 10,
    },
  };
}

/**
 * Aggregates section rows and credits by Department.
 *
 * @param {number} cycleId
 * @param {number[]|null} [scopeDepartmentIds=null]
 * @returns {Promise<{ rows: Array<{ department: string, school: string, sections: number, credits: number }>, total: { sections: number, credits: number } }>}
 */
async function getDepartmentSummary(cycleId, scopeDepartmentIds = null) {
  const scope = buildScopeClause(scopeDepartmentIds, 'o');
  const sql = `
    SELECT 
      COALESCE(NULLIF(TRIM(o.department), ''), 'Unassigned') AS department,
      COALESCE(MAX(NULLIF(TRIM(o.school), '')), 'Unassigned') AS school,
      COUNT(s.id)::int AS sections,
      ROUND(SUM(o.credits)::numeric, 1)::float8 AS credits
    FROM app.plan_section s
    JOIN app.plan_offering o ON o.id = s.offering_id
    WHERE o.cycle_id = :cycleId
      AND o.status = 'ACTIVE'
      AND s.status = 'ACTIVE'
      ${scope.sql}
    GROUP BY COALESCE(NULLIF(TRIM(o.department), ''), 'Unassigned')
    ORDER BY department ASC
  `;

  const rows = await sequelize.query(sql, {
    replacements: { cycleId: parseInt(cycleId, 10), ...scope.replacements },
    type: sequelize.QueryTypes.SELECT,
  });

  let totalSections = 0;
  let totalCredits = 0;
  const formattedRows = rows.map(r => {
    const sections = parseInt(r.sections, 10) || 0;
    const credits = parseFloat(r.credits) || 0;
    totalSections += sections;
    totalCredits += credits;
    return {
      department: r.department,
      school: r.school,
      sections,
      credits,
    };
  });

  return {
    rows: formattedRows,
    total: {
      sections: totalSections,
      credits: Math.round(totalCredits * 10) / 10,
    },
  };
}

module.exports = {
  buildScopeClause,
  getSchoolSummary,
  getDepartmentSummary,
};
