// server/service/planning/reports/currentPlanSummary.js
'use strict';

const sequelize = require('../../../config/connection');
const { PlanCycle } = require('../../../models/planning');
const { buildScopeClause } = require('./summaryQueries');

/**
 * Gets the current plan summary for a cycle.
 * Returns high-level metrics about the generated plan.
 *
 * @param {number} cycleId - Planning cycle ID
 * @param {object} options
 * @param {number[]|null} [options.scopeDepartmentIds=null] - Optional department scope
 * @returns {Promise<object>} Current plan summary
 */
async function getCurrentPlanSummary(cycleId, options = {}) {
  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    throw new Error(`Cycle ${cycleId} not found`);
  }

  const scope = buildScopeClause(options.scopeDepartmentIds, 'o');

  const summarySql = `
    SELECT
      COUNT(DISTINCT s.id)::int AS section_rows,
      COUNT(DISTINCT o.id)::int AS offerings,
      COUNT(DISTINCT o.course_code)::int AS unique_courses,
      COALESCE(SUM(o.credits), 0)::float AS total_credits,
      COUNT(DISTINCT CASE WHEN s.status = 'ACTIVE' THEN s.id END)::int AS active_sections,
      COUNT(DISTINCT CASE WHEN s.status = 'CANCELLED' THEN s.id END)::int AS cancelled_sections,
      COALESCE(SUM(s.capacity), 0)::int AS capacity_total,
      COALESCE(SUM(s.enrolled), 0)::int AS enrolled_total,
      COALESCE(SUM(o.demand_count), 0)::int AS total_demand,
      COUNT(DISTINCT psf.faculty_id)::int AS faculty_assigned,
      COUNT(DISTINCT CASE WHEN psf.faculty_id IS NULL THEN s.id END)::int AS faculty_unassigned,
      COUNT(DISTINCT CASE WHEN o.department IS NULL OR TRIM(o.department) = '' THEN o.id END)::int AS owner_unresolved,
      COUNT(DISTINCT CASE WHEN s.section_id IS NULL OR TRIM(s.section_id) = '' THEN s.id END)::int AS missing_section_id,
      COUNT(DISTINCT CASE WHEN o.capacity_resolved IS NOT NULL THEN o.id END)::int AS capacity_override,
      COUNT(DISTINCT CASE WHEN s.source = 'MANUAL' THEN s.id END)::int AS manual_edits,
      COUNT(DISTINCT CASE WHEN s.locked = true THEN s.id END)::int AS locked_sections
    FROM app.plan_section s
    JOIN app.plan_offering o ON o.id = s.offering_id
    LEFT JOIN app.plan_section_faculty psf ON psf.section_id = s.id
    WHERE o.cycle_id = :cycleId
      ${scope.sql}
  `;

  const rows = await sequelize.query(summarySql, {
    replacements: { cycleId: parseInt(cycleId, 10), ...scope.replacements },
    type: sequelize.QueryTypes.SELECT,
  });

  const row = rows[0] || {};

  const total_demand = row.total_demand || 0;
  const capacity_total = row.capacity_total || 0;
  const demand_coverage_percent = total_demand > 0
    ? Math.round((capacity_total / total_demand) * 100)
    : 0;

  return {
    academic_year: cycle.academic_year,
    section_rows: row.section_rows || 0,
    offerings: row.offerings || 0,
    unique_courses: row.unique_courses || 0,
    total_credits: Math.round((row.total_credits || 0) * 10) / 10,
    active_sections: row.active_sections || 0,
    cancelled_sections: row.cancelled_sections || 0,
    capacity_total: row.capacity_total || 0,
    enrolled_total: row.enrolled_total || 0,
    demand_coverage_percent,
    faculty_assigned: row.faculty_assigned || 0,
    faculty_unassigned: row.faculty_unassigned || 0,
    owner_unresolved: row.owner_unresolved || 0,
    missing_section_id: row.missing_section_id || 0,
    capacity_override: row.capacity_override || 0,
    manual_edits: row.manual_edits || 0,
    locked_sections: row.locked_sections || 0,
  };
}

/**
 * Gets school-level summary for a cycle.
 *
 * @param {number} cycleId - Planning cycle ID
 * @param {object} options
 * @param {number[]|null} [options.scopeDepartmentIds=null] - Optional department scope
 * @returns {Promise<Array<object>>} School summary rows
 */
async function getSchoolSummary(cycleId, options = {}) {
  const scope = buildScopeClause(options.scopeDepartmentIds, 'o');

  const schoolSql = `
    SELECT
      COALESCE(NULLIF(TRIM(o.school), ''), 'Unassigned') AS school,
      COUNT(DISTINCT s.id)::int AS section_rows,
      COALESCE(SUM(o.credits), 0)::float AS credits,
      COUNT(DISTINCT o.course_code)::int AS unique_courses,
      COUNT(DISTINCT CASE WHEN s.status = 'ACTIVE' THEN s.id END)::int AS active_sections,
      COALESCE(SUM(s.capacity), 0)::int AS capacity,
      COALESCE(SUM(s.enrolled), 0)::int AS enrolled
    FROM app.plan_section s
    JOIN app.plan_offering o ON o.id = s.offering_id
    WHERE o.cycle_id = :cycleId
      AND s.status = 'ACTIVE'
      AND o.status = 'ACTIVE'
      ${scope.sql}
    GROUP BY COALESCE(NULLIF(TRIM(o.school), ''), 'Unassigned')
    ORDER BY school ASC
  `;

  const rows = await sequelize.query(schoolSql, {
    replacements: { cycleId: parseInt(cycleId, 10), ...scope.replacements },
    type: sequelize.QueryTypes.SELECT,
  });

  return rows.map(row => ({
    school: row.school,
    section_rows: row.section_rows || 0,
    credits: Math.round((row.credits || 0) * 10) / 10,
    unique_courses: row.unique_courses || 0,
    active_sections: row.active_sections || 0,
    capacity: row.capacity || 0,
    enrolled: row.enrolled || 0,
  }));
}

/**
 * Gets department-level summary for a cycle.
 *
 * @param {number} cycleId - Planning cycle ID
 * @param {object} options
 * @param {number[]|null} [options.scopeDepartmentIds=null] - Optional department scope
 * @returns {Promise<Array<object>>} Department summary rows
 */
async function getDepartmentSummary(cycleId, options = {}) {
  const scope = buildScopeClause(options.scopeDepartmentIds, 'o');

  const deptSql = `
    SELECT
      COALESCE(NULLIF(TRIM(o.department), ''), 'Unassigned') AS department,
      COUNT(DISTINCT s.id)::int AS section_rows,
      COALESCE(SUM(o.credits), 0)::float AS credits,
      COUNT(DISTINCT o.course_code)::int AS unique_courses,
      COUNT(DISTINCT CASE WHEN s.status = 'ACTIVE' THEN s.id END)::int AS active_sections,
      COALESCE(SUM(s.capacity), 0)::int AS capacity,
      COALESCE(SUM(s.enrolled), 0)::int AS enrolled
    FROM app.plan_section s
    JOIN app.plan_offering o ON o.id = s.offering_id
    WHERE o.cycle_id = :cycleId
      AND s.status = 'ACTIVE'
      AND o.status = 'ACTIVE'
      ${scope.sql}
    GROUP BY COALESCE(NULLIF(TRIM(o.department), ''), 'Unassigned')
    ORDER BY department ASC
  `;

  const rows = await sequelize.query(deptSql, {
    replacements: { cycleId: parseInt(cycleId, 10), ...scope.replacements },
    type: sequelize.QueryTypes.SELECT,
  });

  return rows.map(row => ({
    department: row.department,
    section_rows: row.section_rows || 0,
    credits: Math.round((row.credits || 0) * 10) / 10,
    unique_courses: row.unique_courses || 0,
    active_sections: row.active_sections || 0,
    capacity: row.capacity || 0,
    enrolled: row.enrolled || 0,
  }));
}

/**
 * Gets unique course summary for a cycle.
 * Unique means unique course_code, not unique offering.
 *
 * @param {number} cycleId - Planning cycle ID
 * @param {object} options
 * @param {number[]|null} [options.scopeDepartmentIds=null] - Optional department scope
 * @returns {Promise<Array<object>>} Unique course summary rows
 */
async function getUniqueCourseSummary(cycleId, options = {}) {
  const scope = buildScopeClause(options.scopeDepartmentIds, 'o');

  const courseSql = `
    SELECT DISTINCT
      o.course_code,
      o.course_title,
      o.credits,
      o.area,
      COALESCE(NULLIF(TRIM(o.department), ''), 'Unassigned') AS department,
      COALESCE(NULLIF(TRIM(o.school), ''), 'Unassigned') AS school
    FROM app.plan_offering o
    WHERE o.cycle_id = :cycleId
      AND o.status = 'ACTIVE'
      ${scope.sql}
    ORDER BY o.course_code ASC
  `;

  const rows = await sequelize.query(courseSql, {
    replacements: { cycleId: parseInt(cycleId, 10), ...scope.replacements },
    type: sequelize.QueryTypes.SELECT,
  });

  return rows.map(row => ({
    course_code: row.course_code,
    course_title: row.course_title,
    credits: row.credits ? parseFloat(row.credits) : 0,
    area: row.area || null,
    department: row.department,
    school: row.school,
  }));
}

/**
 * Gets section-level summary for a cycle.
 *
 * @param {number} cycleId - Planning cycle ID
 * @param {object} options
 * @param {number[]|null} [options.scopeDepartmentIds=null] - Optional department scope
 * @returns {Promise<Array<object>>} Section summary rows
 */
async function getSectionSummary(cycleId, options = {}) {
  const scope = buildScopeClause(options.scopeDepartmentIds, 'o');

  const sectionSql = `
    SELECT
      s.id,
      s.cycle_id,
      s.offering_id,
      s.batch,
      s.semester,
      s.course_code,
      s.seq,
      s.section_id,
      s.section_letters,
      s.capacity,
      s.enrolled,
      s.major_attribute,
      s.minor_attribute,
      s.remark,
      s.source,
      s.locked,
      s.status,
      o.course_title,
      o.credits,
      o.area,
      o.department,
      o.school
    FROM app.plan_section s
    JOIN app.plan_offering o ON o.id = s.offering_id
    WHERE s.cycle_id = :cycleId
      ${scope.sql}
    ORDER BY s.batch, s.semester, s.course_code, s.seq
  `;

  const rows = await sequelize.query(sectionSql, {
    replacements: { cycleId: parseInt(cycleId, 10), ...scope.replacements },
    type: sequelize.QueryTypes.SELECT,
  });

  return rows.map(row => ({
    id: row.id,
    cycle_id: row.cycle_id,
    offering_id: row.offering_id,
    batch: row.batch,
    semester: row.semester,
    course_code: row.course_code,
    seq: row.seq,
    section_id: row.section_id,
    section_letters: row.section_letters,
    capacity: row.capacity,
    enrolled: row.enrolled,
    major_attribute: row.major_attribute,
    minor_attribute: row.minor_attribute,
    remark: row.remark,
    source: row.source,
    locked: row.locked,
    status: row.status,
    course_title: row.course_title,
    credits: row.credits ? parseFloat(row.credits) : 0,
    area: row.area,
    department: row.department,
    school: row.school,
  }));
}

/**
 * Gets generation source summary for a cycle.
 * Shows how many offerings came from each source type.
 *
 * @param {number} cycleId - Planning cycle ID
 * @returns {Promise<object>} Source summary
 */
async function getGenerationSourceSummary(cycleId) {
  const sourceSql = `
    SELECT
      source,
      COUNT(*)::int AS count
    FROM app.plan_offering
    WHERE cycle_id = :cycleId
      AND status = 'ACTIVE'
    GROUP BY source
  `;

  const rows = await sequelize.query(sourceSql, {
    replacements: { cycleId: parseInt(cycleId, 10) },
    type: sequelize.QueryTypes.SELECT,
  });

  const sourceSummary = {
    DEMAND: 0,
    COPY_FORWARD: 0,
    MANUAL: 0,
    XLSX: 0,
  };

  for (const row of rows) {
    if (sourceSummary.hasOwnProperty(row.source)) {
      sourceSummary[row.source] = row.count;
    }
  }

  return sourceSummary;
}

module.exports = {
  getCurrentPlanSummary,
  getSchoolSummary,
  getDepartmentSummary,
  getUniqueCourseSummary,
  getSectionSummary,
  getGenerationSourceSummary,
};
