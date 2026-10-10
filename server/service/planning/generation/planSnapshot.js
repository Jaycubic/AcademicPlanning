// server/service/planning/generation/planSnapshot.js
'use strict';

const sequelize = require('../../../config/connection');
const { PlanOffering, PlanSection, PlanSectionFaculty } = require('../../../models/planning');

/**
 * Builds a lightweight JSON summary snapshot of a plan.
 * This is for audit/logging and response metadata only.
 *
 * @param {number} cycleId - Planning cycle ID
 * @param {object} options
 * @param {object} [options.transaction] - Optional Sequelize transaction
 * @returns {Promise<object>} Plan snapshot
 */
async function buildPlanSnapshot(cycleId, { transaction } = {}) {
  const queryOptions = {
    replacements: { cycleId: parseInt(cycleId, 10) },
    type: sequelize.QueryTypes.SELECT,
  };

  if (transaction) {
    queryOptions.transaction = transaction;
  }

  // Count section rows
  const sectionCountSql = `
    SELECT COUNT(*)::int AS count
    FROM app.plan_section
    WHERE cycle_id = :cycleId
      AND status = 'ACTIVE'
  `;
  const sectionRows = await sequelize.query(sectionCountSql, queryOptions);
  const section_rows = sectionRows[0]?.count || 0;

  // Count offerings
  const offeringCountSql = `
    SELECT COUNT(*)::int AS count
    FROM app.plan_offering
    WHERE cycle_id = :cycleId
      AND status = 'ACTIVE'
  `;
  const offeringRows = await sequelize.query(offeringCountSql, queryOptions);
  const offerings = offeringRows[0]?.count || 0;

  // Count unique courses
  const uniqueCourseSql = `
    SELECT COUNT(DISTINCT course_code)::int AS count
    FROM app.plan_offering
    WHERE cycle_id = :cycleId
      AND status = 'ACTIVE'
  `;
  const uniqueCourseRows = await sequelize.query(uniqueCourseSql, queryOptions);
  const unique_courses = uniqueCourseRows[0]?.count || 0;

  // Sum credits
  const creditsSql = `
    SELECT COALESCE(SUM(o.credits), 0)::float AS total
    FROM app.plan_section s
    JOIN app.plan_offering o ON o.id = s.offering_id
    WHERE s.cycle_id = :cycleId
      AND s.status = 'ACTIVE'
      AND o.status = 'ACTIVE'
  `;
  const creditsRows = await sequelize.query(creditsSql, queryOptions);
  const total_credits = Math.round((creditsRows[0]?.total || 0) * 10) / 10;

  // Count faculty assigned
  const facultySql = `
    SELECT COUNT(DISTINCT psf.faculty_id)::int AS count
    FROM app.plan_section_faculty psf
    JOIN app.plan_section s ON s.id = psf.section_pk
    WHERE s.cycle_id = :cycleId
      AND s.status = 'ACTIVE'
  `;
  const facultyRows = await sequelize.query(facultySql, queryOptions);
  const faculty_assigned = facultyRows[0]?.count || 0;

  // Count by source
  const sourceSql = `
    SELECT
      COALESCE(source, 'UNKNOWN') AS source,
      COUNT(*)::int AS count
    FROM app.plan_offering
    WHERE cycle_id = :cycleId
      AND status = 'ACTIVE'
    GROUP BY source
  `;
  const sourceRows = await sequelize.query(sourceSql, queryOptions);
  const source_counts = {
    DEMAND: 0,
    COPY_FORWARD: 0,
    MANUAL: 0,
    XLSX: 0,
  };
  for (const row of sourceRows) {
    if (source_counts.hasOwnProperty(row.source)) {
      source_counts[row.source] = row.count;
    }
  }

  return {
    section_rows,
    offerings,
    unique_courses,
    total_credits,
    faculty_assigned,
    source_counts,
  };
}

module.exports = {
  buildPlanSnapshot,
};
