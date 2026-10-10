// server/service/planning/reports/timetableFeed.js
'use strict';

const sequelize = require('../../../config/connection');
const { PlanCycle } = require('../../../models/planning');
const { buildScopeClause } = require('./summaryQueries');

/**
 * Generates timetable feed data and room readiness metrics.
 *
 * @param {number} cycleId
 * @param {object} opts
 * @param {number|string} [opts.department_id]
 * @param {number[]|null} [scopeDepartmentIds=null]
 * @returns {Promise<{ rows: Array<object>, meta: object }>}
 */
async function getTimetableFeed(cycleId, opts = {}, scopeDepartmentIds = null) {
  const { department_id = null } = opts;
  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const err = new Error('Cycle not found');
    err.http = 404;
    err.code = 'CYCLE_NOT_FOUND';
    throw err;
  }

  const allowedStatuses = ['SECTIONED', 'FACULTY_ENTRY', 'UNDER_REVIEW', 'LOCKED'];
  if (!allowedStatuses.includes(cycle.status)) {
    const err = new Error(`Timetable feed requires cycle status >= SECTIONED (current: ${cycle.status})`);
    err.http = 409;
    err.code = 'CYCLE_STATE';
    throw err;
  }

  // 1. Analyze classrooms from app.classroom_master
  const roomSql = `
    SELECT 
      classroom_type,
      NULLIF(regexp_replace(capacity, '[^0-9]', '', 'g'), '')::int AS parsed_capacity
    FROM app.classroom_master;
  `;
  const roomRows = await sequelize.query(roomSql, {
    type: sequelize.QueryTypes.SELECT,
  });

  let roomCount = 0;
  let maxRoomCapacity = 0;
  const byType = {};

  for (const r of roomRows) {
    const cap = r.parsed_capacity !== null && !isNaN(r.parsed_capacity) ? parseInt(r.parsed_capacity, 10) : null;
    if (cap !== null && cap > 0) {
      roomCount++;
      if (cap > maxRoomCapacity) {
        maxRoomCapacity = cap;
      }
      const type = r.classroom_type ? r.classroom_type.trim() : 'Unknown';
      byType[type] = (byType[type] || 0) + 1;
    }
  }

  // 2. Query sections
  const scope = buildScopeClause(scopeDepartmentIds, 'o');
  const deptFilter = department_id ? ' AND o.department_id = :deptId' : '';
  const deptReplacements = department_id ? { deptId: Number(department_id) } : {};

  const sql = `
    SELECT 
      s.id AS section_pk,
      s.section_id,
      s.batch,
      s.semester,
      o.semester_no,
      s.course_code,
      o.course_title,
      o.credits::float8 AS credits,
      o.sessions,
      s.capacity,
      s.enrolled,
      s.is_merged,
      COALESCE(o.department, 'Unassigned') AS department,
      COALESCE(o.school, 'Unassigned') AS school,
      o.area,
      s.remark,
      -- Primary faculty
      (
        SELECT json_build_object(
          'faculty_id', sf.faculty_id,
          'name', COALESCE(f.name, sf.faculty_name_raw, 'TBD'),
          'employment_type', sf.employment_type,
          'is_tbd', sf.is_tbd
        )
        FROM app.plan_section_faculty sf
        LEFT JOIN app.faculty f ON f.id = sf.faculty_id
        WHERE sf.section_pk = s.id AND sf.role = 'PRIMARY'
        LIMIT 1
      ) AS pf,
      -- Secondary faculty
      (
        SELECT json_build_object(
          'faculty_id', sf.faculty_id,
          'name', COALESCE(f.name, sf.faculty_name_raw),
          'employment_type', sf.employment_type
        )
        FROM app.plan_section_faculty sf
        LEFT JOIN app.faculty f ON f.id = sf.faculty_id
        WHERE sf.section_pk = s.id AND sf.role = 'SECONDARY'
        LIMIT 1
      ) AS sf
    FROM app.plan_section s
    JOIN app.plan_offering o ON o.id = s.offering_id
    WHERE s.cycle_id = :cycleId
      AND s.status = 'ACTIVE'
      AND o.status = 'ACTIVE'
      ${deptFilter}
      ${scope.sql}
    ORDER BY s.course_code ASC, s.batch ASC, s.seq ASC;
  `;

  const rows = await sequelize.query(sql, {
    replacements: {
      cycleId: parseInt(cycleId, 10),
      ...deptReplacements,
      ...scope.replacements,
    },
    type: sequelize.QueryTypes.SELECT,
  });

  let missingSessionsCount = 0;
  let sectionsOverMaxRoom = 0;
  let tbdPrimaryCount = 0;

  const formattedRows = rows.map(r => {
    const cap = r.capacity !== null && r.capacity !== undefined ? parseInt(r.capacity, 10) : null;
    const needsLargeRoom = maxRoomCapacity > 0 && cap !== null && cap > maxRoomCapacity;
    if (needsLargeRoom) sectionsOverMaxRoom++;

    if (r.sessions === null || r.sessions === undefined) {
      missingSessionsCount++;
    }

    const pf = r.pf || null;
    if (pf && pf.is_tbd) {
      tbdPrimaryCount++;
    }

    return {
      cycle_id: Number(cycleId),
      section_pk: Number(r.section_pk),
      section_id: r.section_id || null,
      batch: r.batch,
      semester: r.semester,
      semester_no: r.semester_no !== null ? Number(r.semester_no) : null,
      course_code: r.course_code,
      course_title: r.course_title,
      credits: parseFloat(r.credits) || 0,
      sessions: r.sessions !== null ? Number(r.sessions) : null,
      capacity: cap,
      enrolled: parseInt(r.enrolled, 10) || 0,
      is_merged: !!r.is_merged,
      department: r.department,
      school: r.school,
      area: r.area || null,
      primary_faculty_id: pf?.faculty_id || null,
      secondary_faculty_id: r.sf?.faculty_id || null,
      pf: pf ? {
        faculty_id: pf.faculty_id || null,
        name: pf.name || null,
        employment_type: pf.employment_type || null,
        is_tbd: !!pf.is_tbd,
      } : null,
      sf: r.sf ? {
        faculty_id: r.sf.faculty_id || null,
        name: r.sf.name || null,
        employment_type: r.sf.employment_type || null,
      } : null,
      remark: r.remark || null,
      needs_large_room: needsLargeRoom,
    };
  });

  return {
    rows: formattedRows,
    meta: {
      sections: formattedRows.length,
      missing_sessions: missingSessionsCount,
      rooms: {
        count: roomCount,
        max_capacity: maxRoomCapacity,
        by_type: byType,
      },
      sections_over_max_room: sectionsOverMaxRoom,
      tbd_primary: tbdPrimaryCount,
    },
  };
}

/**
 * Formats timetable feed as CSV string.
 *
 * @param {Array<object>} rows
 * @returns {string}
 */
function timetableFeedToCsv(rows) {
  const headers = [
    'Section PK',
    'Section ID',
    'Batch',
    'Semester',
    'Semester No',
    'Course Code',
    'Course Title',
    'Credits',
    'Sessions',
    'Capacity',
    'Enrolled',
    'Is Merged',
    'Department',
    'School',
    'Area',
    'Primary Faculty ID',
    'Primary Faculty Name',
    'Primary Faculty Type',
    'Secondary Faculty ID',
    'Secondary Faculty Name',
    'Secondary Faculty Type',
    'Remark',
    'Needs Large Room',
  ];

  function escapeCsv(val) {
    if (val === null || val === undefined) return '';
    const str = String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  const lines = [headers.join(',')];
  for (const r of rows) {
    lines.push([
      escapeCsv(r.section_pk),
      escapeCsv(r.section_id),
      escapeCsv(r.batch),
      escapeCsv(r.semester),
      escapeCsv(r.semester_no),
      escapeCsv(r.course_code),
      escapeCsv(r.course_title),
      escapeCsv(r.credits),
      escapeCsv(r.sessions),
      escapeCsv(r.capacity),
      escapeCsv(r.enrolled),
      escapeCsv(r.is_merged ? 'Yes' : 'No'),
      escapeCsv(r.department),
      escapeCsv(r.school),
      escapeCsv(r.area),
      escapeCsv(r.pf?.faculty_id),
      escapeCsv(r.pf?.name),
      escapeCsv(r.pf?.employment_type),
      escapeCsv(r.sf?.faculty_id),
      escapeCsv(r.sf?.name),
      escapeCsv(r.sf?.employment_type),
      escapeCsv(r.remark),
      escapeCsv(r.needs_large_room ? 'Yes' : 'No'),
    ].join(','));
  }

  return lines.join('\n');
}

module.exports = {
  getTimetableFeed,
  timetableFeedToCsv,
};
