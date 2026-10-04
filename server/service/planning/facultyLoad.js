// server/service/planning/facultyLoad.js
'use strict';

const sequelize = require('../../config/connection');

/**
 * Computes planned workload credits for a list of faculty IDs in a given cycle.
 * Queries active sections only; role-agnostic (both PRIMARY and SECONDARY credits count).
 *
 * @param {number} cycleId
 * @param {number[]} facultyIds
 * @returns {Promise<Map<number, number>>} Map of faculty_id -> planned_credits
 */
async function plannedLoad(cycleId, facultyIds = []) {
  const result = new Map();
  if (!cycleId || !facultyIds || facultyIds.length === 0) {
    return result;
  }

  const ids = Array.from(new Set(facultyIds.map(Number).filter(id => !isNaN(id))));
  if (ids.length === 0) return result;

  const sql = `
    SELECT 
      sf.faculty_id,
      SUM(COALESCE(sf.credits, 0))::float8 AS planned
    FROM app.plan_section_faculty sf
    JOIN app.plan_section s ON s.id = sf.section_pk
    JOIN app.plan_offering o ON o.id = s.offering_id
    WHERE s.cycle_id = :cycleId
      AND s.status = 'ACTIVE'
      AND o.status = 'ACTIVE'
      AND sf.faculty_id = ANY(:ids)
    GROUP BY sf.faculty_id
  `;

  const rows = await sequelize.query(sql, {
    replacements: { cycleId: parseInt(cycleId, 10), ids },
    type: sequelize.QueryTypes.SELECT,
  });

  for (const r of rows) {
    result.set(Number(r.faculty_id), Number(r.planned) || 0);
  }

  // Ensure all requested IDs have entries in the Map (0 if no active sections)
  for (const id of ids) {
    if (!result.has(id)) {
      result.set(id, 0);
    }
  }

  return result;
}

/**
 * Loads detailed assigned section rows for a single faculty member in a given cycle.
 *
 * @param {number} cycleId
 * @param {number} facultyId
 * @returns {Promise<Array<object>>}
 */
async function loadRows(cycleId, facultyId) {
  if (!cycleId || !facultyId) return [];

  const sql = `
    SELECT 
      s.id AS section_pk,
      s.section_id,
      s.batch,
      s.semester,
      s.course_code,
      o.course_title,
      sf.credits::float8 AS credits,
      sf.role
    FROM app.plan_section_faculty sf
    JOIN app.plan_section s ON s.id = sf.section_pk
    JOIN app.plan_offering o ON o.id = s.offering_id
    WHERE s.cycle_id = :cycleId
      AND s.status = 'ACTIVE'
      AND o.status = 'ACTIVE'
      AND sf.faculty_id = :facultyId
    ORDER BY s.course_code ASC, s.section_id ASC
  `;

  const rows = await sequelize.query(sql, {
    replacements: {
      cycleId: parseInt(cycleId, 10),
      facultyId: parseInt(facultyId, 10),
    },
    type: sequelize.QueryTypes.SELECT,
  });

  return rows.map(r => ({
    section_pk: Number(r.section_pk),
    section_id: r.section_id,
    batch: r.batch,
    semester: r.semester,
    course_code: r.course_code,
    course_title: r.course_title,
    credits: r.credits !== null ? Number(r.credits) : null,
    role: r.role,
  }));
}

module.exports = {
  plannedLoad,
  loadRows,
};
