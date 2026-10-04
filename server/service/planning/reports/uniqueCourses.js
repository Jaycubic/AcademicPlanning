// server/service/planning/reports/uniqueCourses.js
'use strict';

const sequelize = require('../../../config/connection');
const { buildScopeClause } = require('./summaryQueries');

/**
 * Returns Unique Course summary aggregated by department.
 * The Unique Course set is defined by the first occurrence of each Course Code
 * (the offering with lowest o.id having at least one active section).
 *
 * @param {number} cycleId
 * @param {number[]|null} [scopeDepartmentIds=null]
 * @returns {Promise<{ rows: Array<{ department: string, courses: number, credits: number }>, total: { courses: number, credits: number }, meta: object }>}
 */
async function getUniqueCoursesSummary(cycleId, scopeDepartmentIds = null) {
  const scope = buildScopeClause(scopeDepartmentIds, 'o');
  const sql = `
    WITH first_off AS (
      SELECT DISTINCT ON (o.course_code) 
        o.id,
        o.course_code,
        o.credits,
        COALESCE(NULLIF(TRIM(o.department), ''), 'Unassigned') AS department
      FROM app.plan_offering o
      WHERE o.cycle_id = :cycleId 
        AND o.status = 'ACTIVE'
        AND EXISTS (
          SELECT 1 FROM app.plan_section s 
          WHERE s.offering_id = o.id AND s.status = 'ACTIVE'
        )
        ${scope.sql}
      ORDER BY o.course_code, o.id ASC
    )
    SELECT 
      department,
      COUNT(*)::int AS courses,
      ROUND(SUM(credits)::numeric, 1)::float8 AS credits
    FROM first_off
    GROUP BY department
    ORDER BY department ASC;
  `;

  const rows = await sequelize.query(sql, {
    replacements: { cycleId: parseInt(cycleId, 10), ...scope.replacements },
    type: sequelize.QueryTypes.SELECT,
  });

  let totalCourses = 0;
  let totalCredits = 0;
  const formattedRows = rows.map(r => {
    const courses = parseInt(r.courses, 10) || 0;
    const credits = parseFloat(r.credits) || 0;
    totalCourses += courses;
    totalCredits += credits;
    return {
      department: r.department,
      courses,
      credits,
    };
  });

  return {
    rows: formattedRows,
    total: {
      courses: totalCourses,
      credits: Math.round(totalCredits * 10) / 10,
    },
    meta: {
      rule: 'First occurrence of each course code',
    },
  };
}

/**
 * Returns detailed paginated list of unique courses in the cycle.
 *
 * @param {number} cycleId
 * @param {{ page?: number, limit?: number, q?: string }} opts
 * @param {number[]|null} [scopeDepartmentIds=null]
 * @returns {Promise<{ rows: Array<object>, total: number, page: number, limit: number, total_pages: number, meta: object }>}
 */
async function getUniqueCoursesDetail(cycleId, { page = 1, limit = 50, q = '' } = {}, scopeDepartmentIds = null) {
  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
  const offset = (pageNum - 1) * limitNum;

  const scope = buildScopeClause(scopeDepartmentIds, 'o');
  const searchFilter = q && q.trim()
    ? ` AND (fo.course_code ILIKE :search OR fo.course_title ILIKE :search)`
    : '';
  const searchReplacement = q && q.trim() ? { search: `%${q.trim()}%` } : {};

  const countSql = `
    WITH first_off AS (
      SELECT DISTINCT ON (o.course_code) 
        o.id,
        o.course_code,
        o.course_title,
        o.department
      FROM app.plan_offering o
      WHERE o.cycle_id = :cycleId 
        AND o.status = 'ACTIVE'
        AND EXISTS (
          SELECT 1 FROM app.plan_section s 
          WHERE s.offering_id = o.id AND s.status = 'ACTIVE'
        )
        ${scope.sql}
      ORDER BY o.course_code, o.id ASC
    )
    SELECT COUNT(*)::int AS total
    FROM first_off fo
    WHERE 1=1 ${searchFilter};
  `;

  const [countRes] = await sequelize.query(countSql, {
    replacements: { cycleId: parseInt(cycleId, 10), ...scope.replacements, ...searchReplacement },
    type: sequelize.QueryTypes.SELECT,
  });
  const total = parseInt(countRes?.total, 10) || 0;

  const dataSql = `
    WITH first_off AS (
      SELECT DISTINCT ON (o.course_code) 
        o.id,
        o.cycle_id,
        o.course_code,
        o.course_title,
        o.credits,
        o.department,
        o.school,
        o.area,
        o.batch,
        o.semester
      FROM app.plan_offering o
      WHERE o.cycle_id = :cycleId 
        AND o.status = 'ACTIVE'
        AND EXISTS (
          SELECT 1 FROM app.plan_section s 
          WHERE s.offering_id = o.id AND s.status = 'ACTIVE'
        )
        ${scope.sql}
      ORDER BY o.course_code, o.id ASC
    )
    SELECT 
      fo.course_code,
      fo.course_title,
      fo.credits::float8 AS credits,
      COALESCE(fo.department, 'Unassigned') AS department,
      COALESCE(fo.school, 'Unassigned') AS school,
      fo.area,
      fo.batch AS first_batch,
      fo.semester AS first_semester,
      (
        SELECT s.section_id 
        FROM app.plan_section s 
        WHERE s.offering_id = fo.id AND s.status = 'ACTIVE' 
        ORDER BY s.seq ASC LIMIT 1
      ) AS first_section_id,
      (
        SELECT s.id 
        FROM app.plan_section s 
        WHERE s.offering_id = fo.id AND s.status = 'ACTIVE' 
        ORDER BY s.seq ASC LIMIT 1
      ) AS first_section_pk,
      (
        SELECT COUNT(s2.id)::int 
        FROM app.plan_section s2 
        JOIN app.plan_offering o2 ON o2.id = s2.offering_id 
        WHERE o2.cycle_id = fo.cycle_id 
          AND o2.course_code = fo.course_code 
          AND o2.status = 'ACTIVE' 
          AND s2.status = 'ACTIVE'
      ) AS sections_total_across_cycle,
      (
        SELECT COUNT(DISTINCT o3.batch)::int 
        FROM app.plan_offering o3 
        WHERE o3.cycle_id = fo.cycle_id 
          AND o3.course_code = fo.course_code 
          AND o3.status = 'ACTIVE' 
          AND EXISTS (
            SELECT 1 FROM app.plan_section s3 
            WHERE s3.offering_id = o3.id AND s3.status = 'ACTIVE'
          )
      ) AS batches_count
    FROM first_off fo
    WHERE 1=1 ${searchFilter}
    ORDER BY fo.course_code ASC
    LIMIT :limit OFFSET :offset;
  `;

  const rows = await sequelize.query(dataSql, {
    replacements: {
      cycleId: parseInt(cycleId, 10),
      ...scope.replacements,
      ...searchReplacement,
      limit: limitNum,
      offset,
    },
    type: sequelize.QueryTypes.SELECT,
  });

  return {
    rows: rows.map(r => ({
      course_code: r.course_code,
      course_title: r.course_title,
      credits: parseFloat(r.credits) || 0,
      department: r.department,
      school: r.school,
      area: r.area,
      first_batch: r.first_batch,
      first_semester: r.first_semester,
      first_section_id: r.first_section_id,
      first_section_pk: r.first_section_pk,
      sections_total_across_cycle: parseInt(r.sections_total_across_cycle, 10) || 0,
      batches_count: parseInt(r.batches_count, 10) || 0,
    })),
    total,
    page: pageNum,
    limit: limitNum,
    total_pages: Math.ceil(total / limitNum) || 1,
    meta: {
      rule: 'First occurrence of each course code',
    },
  };
}

module.exports = {
  getUniqueCoursesSummary,
  getUniqueCoursesDetail,
};
