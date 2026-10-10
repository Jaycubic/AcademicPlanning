// server/service/planning/reports/planningWorkbookView.js
'use strict';

const sequelize = require('../../../config/connection');
const { PlanCycle } = require('../../../models/planning');
const { buildScopeClause } = require('./summaryQueries');

/**
 * 20 Canonical column headers matching Sheet 1 of the golden reference workbook.
 */
const WORKBOOK_SHEET1_HEADERS = [
  'Academic Year',
  'Batch',
  'Semester',
  'Course Code',
  'Course Title',
  'Credits',
  'Section ID',
  'Capacity',
  'Major',
  'Minor',
  'Area',
  'Department',
  'School',
  'PF Regular/Visiting',
  'Primary Faculty Name',
  'Primary Faculty Credits',
  'Secondary Faculty Name',
  'SF Regular/Visiting',
  'Secondary Faculty Credits',
  'Remark',
];

/**
 * Retrieves the normalized 20-column planning workbook rows for a cycle.
 *
 * @param {number} cycleId
 * @param {object} [opts={}]
 * @param {number[]|null} [opts.department_ids=null] - optional scope restriction
 * @returns {Promise<{ academic_year: string, headers: Array<string>, rows: Array<object>, raw_rows: Array<Array<any>> }>}
 */
async function getPlanningWorkbookRows(cycleId, opts = {}) {
  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const err = new Error(`Cycle ${cycleId} not found`);
    err.http = 404;
    err.code = 'CYCLE_NOT_FOUND';
    throw err;
  }

  const academicYear = cycle.academic_year || 'AY 2027-28';
  const scopeDepartmentIds = Array.isArray(opts.department_ids) && opts.department_ids.length > 0
    ? opts.department_ids.map(Number)
    : null;

  const scopeClause = buildScopeClause(scopeDepartmentIds, 'o');

  const sql = `
    SELECT 
      s.id AS section_pk,
      s.seq,
      s.batch,
      s.semester,
      s.course_code,
      s.section_id,
      s.capacity,
      COALESCE(s.major_attribute, o.major_attribute, '-') AS major,
      COALESCE(s.minor_attribute, o.minor_attribute, '-') AS minor,
      s.remark,
      o.id AS offering_id,
      o.course_title,
      o.credits::float8 AS credits,
      o.semester_no,
      COALESCE(o.area, '') AS area,
      COALESCE(o.department, 'Unassigned') AS department,
      COALESCE(o.school, 'Unassigned') AS school,
      -- Primary faculty
      (
        SELECT sf.is_tbd 
        FROM app.plan_section_faculty sf 
        WHERE sf.section_pk = s.id AND sf.role = 'PRIMARY' 
        LIMIT 1
      ) AS pf_is_tbd,
      (
        SELECT COALESCE(f.name, sf.faculty_name_raw) 
        FROM app.plan_section_faculty sf 
        LEFT JOIN app.faculty f ON f.id = sf.faculty_id
        WHERE sf.section_pk = s.id AND sf.role = 'PRIMARY' 
        LIMIT 1
      ) AS pf_name,
      (
        SELECT sf.employment_type 
        FROM app.plan_section_faculty sf 
        WHERE sf.section_pk = s.id AND sf.role = 'PRIMARY' 
        LIMIT 1
      ) AS pf_regular_visiting,
      (
        SELECT sf.credits::float8 
        FROM app.plan_section_faculty sf 
        WHERE sf.section_pk = s.id AND sf.role = 'PRIMARY' 
        LIMIT 1
      ) AS pf_credits,
      -- Secondary faculty
      (
        SELECT COALESCE(f.name, sf.faculty_name_raw) 
        FROM app.plan_section_faculty sf 
        LEFT JOIN app.faculty f ON f.id = sf.faculty_id
        WHERE sf.section_pk = s.id AND sf.role = 'SECONDARY' 
        LIMIT 1
      ) AS sf_name,
      (
        SELECT sf.employment_type 
        FROM app.plan_section_faculty sf 
        WHERE sf.section_pk = s.id AND sf.role = 'SECONDARY' 
        LIMIT 1
      ) AS sf_regular_visiting,
      (
        SELECT sf.credits::float8 
        FROM app.plan_section_faculty sf 
        WHERE sf.section_pk = s.id AND sf.role = 'SECONDARY' 
        LIMIT 1
      ) AS sf_credits
    FROM app.plan_section s
    JOIN app.plan_offering o ON o.id = s.offering_id
    WHERE s.cycle_id = :cycleId
      AND s.status = 'ACTIVE'
      AND o.status = 'ACTIVE'
      ${scopeClause.sql}
    ORDER BY o.department ASC, s.course_code ASC, s.batch ASC, s.seq ASC;
  `;

  const dbRows = await sequelize.query(sql, {
    replacements: {
      cycleId: parseInt(cycleId, 10),
      ...scopeClause.replacements,
    },
    type: sequelize.QueryTypes.SELECT,
  });

  const formattedObjects = [];
  const rawRows = [];

  for (const r of dbRows) {
    const pfName = r.pf_is_tbd ? 'TBD' : (r.pf_name || '');
    const pfEmpType = r.pf_is_tbd ? 'TBD' : (r.pf_regular_visiting || '');
    const pfCred = r.pf_credits != null ? Number(r.pf_credits) : (pfName ? Number(r.credits) : null);

    const sfName = r.sf_name || '';
    const sfEmpType = r.sf_regular_visiting || '';
    const sfCred = r.sf_credits != null ? Number(r.sf_credits) : null;

    const rowObj = {
      academic_year: academicYear,
      batch: r.batch || '',
      semester: r.semester || '',
      course_code: r.course_code || '',
      course_title: r.course_title || '',
      credits: r.credits != null ? Number(r.credits) : 0,
      section_id: r.section_id || '',
      capacity: r.capacity != null ? Number(r.capacity) : '',
      major: r.major || '-',
      minor: r.minor || '-',
      area: r.area || '',
      department: r.department || '',
      school: r.school || '',
      pf_regular_visiting: pfEmpType,
      primary_faculty_name: pfName,
      primary_faculty_credits: pfCred != null ? pfCred : '',
      secondary_faculty_name: sfName,
      sf_regular_visiting: sfEmpType,
      secondary_faculty_credits: sfCred != null ? sfCred : '',
      remark: r.remark || '',
    };

    const rowArray = [
      rowObj.academic_year,
      rowObj.batch,
      rowObj.semester,
      rowObj.course_code,
      rowObj.course_title,
      rowObj.credits,
      rowObj.section_id,
      rowObj.capacity,
      rowObj.major,
      rowObj.minor,
      rowObj.area,
      rowObj.department,
      rowObj.school,
      rowObj.pf_regular_visiting,
      rowObj.primary_faculty_name,
      rowObj.primary_faculty_credits,
      rowObj.secondary_faculty_name,
      rowObj.sf_regular_visiting,
      rowObj.secondary_faculty_credits,
      rowObj.remark,
    ];

    formattedObjects.push(rowObj);
    rawRows.push(rowArray);
  }

  return {
    academic_year: academicYear,
    headers: WORKBOOK_SHEET1_HEADERS,
    rows: formattedObjects,
    raw_rows: rawRows,
    total_sections: formattedObjects.length,
  };
}

module.exports = {
  WORKBOOK_SHEET1_HEADERS,
  getPlanningWorkbookRows,
};
