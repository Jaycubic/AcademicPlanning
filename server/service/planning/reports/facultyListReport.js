// server/service/planning/reports/facultyListReport.js
'use strict';

const sequelize = require('../../../config/connection');
const { PlanCycle } = require('../../../models/planning');
const { isActiveToken } = require('../activeFlag');

/**
 * Returns paginated list of faculty for reports.
 *
 * @param {number} cycleId
 * @param {object} opts
 * @param {number} [opts.page=1]
 * @param {number} [opts.limit=50]
 * @param {string} [opts.q='']
 * @param {number|string} [opts.department_id]
 * @param {boolean} [opts.include_inactive=false]
 * @param {number[]|null} [scopeDepartmentIds=null]
 * @returns {Promise<{ rows: Array<object>, total: number, page: number, limit: number, total_pages: number, meta: object }>}
 */
async function getFacultyList(cycleId, opts = {}, scopeDepartmentIds = null) {
  const {
    page = 1,
    limit = 50,
    q = '',
    department_id = null,
    include_inactive = false,
  } = opts;

  const cycle = await PlanCycle.findByPk(cycleId);
  const cycleConfig = (cycle && cycle.config) ? cycle.config : {};

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(500, Math.max(1, parseInt(limit, 10) || 50));
  const offset = (pageNum - 1) * limitNum;

  const replacements = {};
  const whereClauses = [];

  // Scoping
  if (scopeDepartmentIds && Array.isArray(scopeDepartmentIds)) {
    const ids = scopeDepartmentIds.map(Number).filter(id => !isNaN(id));
    if (ids.length === 0) {
      whereClauses.push('FALSE');
    } else {
      whereClauses.push('f.department_id = ANY(:scopeDepartmentIds)');
      replacements.scopeDepartmentIds = ids;
    }
  }

  // department_id filter
  if (department_id) {
    const deptId = Number(department_id);
    if (!isNaN(deptId)) {
      whereClauses.push('f.department_id = :department_id');
      replacements.department_id = deptId;
    }
  }

  // search query
  if (q && q.trim()) {
    whereClauses.push('(f.name ILIKE :search OR f.employee_id ILIKE :search)');
    replacements.search = `%${q.trim()}%`;
  }

  const whereStr = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

  // Query all candidates (we filter active token in JS or SQL depending on active flag)
  const querySql = `
    SELECT 
      f.id,
      f.employee_id,
      f.name,
      f.designation,
      f.reporting_manager,
      f.regular_visiting,
      f.workload,
      f.active,
      f.department_id,
      f.school_id,
      f.area_id,
      d.description AS department,
      s.description AS school,
      s.code AS school_code,
      a.name AS area
    FROM app.faculty f
    LEFT JOIN app.department d ON d.id = f.department_id
    LEFT JOIN app.school s ON s.id = f.school_id
    LEFT JOIN app.area a ON a.id = f.area_id
    ${whereStr}
    ORDER BY f.name ASC;
  `;

  const allRows = await sequelize.query(querySql, {
    replacements,
    type: sequelize.QueryTypes.SELECT,
  });

  // Filter inactive if include_inactive is false
  const filtered = include_inactive
    ? allRows
    : allRows.filter(r => isActiveToken(r.active, cycleConfig));

  const total = filtered.length;
  const pagedRows = filtered.slice(offset, offset + limitNum);

  const formattedRows = pagedRows.map((r, idx) => {
    const areaName = r.area ? r.area.trim() : null;
    const designation = r.designation ? r.designation.trim() : '';
    const designationWithArea = areaName
      ? `${designation} - ${areaName}`
      : designation;

    return {
      sr_no: offset + idx + 1,
      id: r.id,
      employee_id: r.employee_id,
      name: r.name,
      designation,
      designation_with_area: designationWithArea,
      school: r.school || null,
      school_code: r.school_code || null,
      reporting_manager: r.reporting_manager,
      department: r.department || null,
      department_id: r.department_id,
      area: areaName,
      regular_visiting: r.regular_visiting,
      workload: r.workload !== null && r.workload !== undefined ? Number(r.workload) : null,
      active: r.active,
      doj: null,
      secondary_designation: null,
    };
  });

  return {
    rows: formattedRows,
    total,
    page: pageNum,
    limit: limitNum,
    total_pages: Math.ceil(total / limitNum) || 1,
    meta: {
      gaps: ['doj', 'secondary_designation'],
    },
  };
}

module.exports = {
  getFacultyList,
};
