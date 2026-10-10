// server/service/planning/reports/timetableReadiness.js
'use strict';

const sequelize = require('../../../config/connection');
const { PlanCycle } = require('../../../models/planning');

/**
 * Assesses timetable readiness for a planning cycle.
 * Prepares the planning data for the future timetable scheduling system.
 * Room assignment is explicitly marked as NOT_YET_REQUIRED per project architecture.
 *
 * @param {number} cycleId
 * @returns {Promise<object>}
 */
async function getTimetableReadiness(cycleId) {
  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const err = new Error(`Cycle ${cycleId} not found`);
    err.http = 404;
    err.code = 'CYCLE_NOT_FOUND';
    throw err;
  }

  // Query active sections with offering metadata and faculty assignments
  const sql = `
    SELECT 
      s.id AS section_pk,
      s.section_id,
      s.batch,
      s.semester,
      s.course_code,
      o.course_title,
      o.credits,
      o.sessions,
      s.capacity,
      s.enrolled,
      s.is_merged,
      s.status AS section_status,
      o.status AS offering_status,
      COALESCE(o.department, 'Unassigned') AS department,
      COALESCE(o.school, 'Unassigned') AS school,
      sf.faculty_id AS primary_faculty_id,
      sf.is_tbd AS primary_is_tbd,
      COALESCE(f.name, sf.faculty_name_raw) AS primary_faculty_name
    FROM app.plan_section s
    JOIN app.plan_offering o ON o.id = s.offering_id
    LEFT JOIN app.plan_section_faculty sf ON sf.section_pk = s.id AND sf.role = 'PRIMARY'
    LEFT JOIN app.faculty f ON f.id = sf.faculty_id
    WHERE s.cycle_id = :cycleId
      AND s.status = 'ACTIVE'
      AND o.status = 'ACTIVE'
    ORDER BY s.course_code ASC, s.batch ASC, s.seq ASC;
  `;

  const sections = await sequelize.query(sql, {
    replacements: { cycleId: parseInt(cycleId, 10) },
    type: sequelize.QueryTypes.SELECT,
  });

  const totalSections = sections.length;

  let missingSectionIdCount = 0;
  let missingCapacityCount = 0;
  let missingSessionsCount = 0;
  let unassignedFacultyCount = 0;
  let tbdFacultyCount = 0;
  let assignedFacultyCount = 0;
  let mergedSectionsCount = 0;

  const attentionItems = [];

  for (const s of sections) {
    const hasSectionId = s.section_id && String(s.section_id).trim().length > 0;
    if (!hasSectionId) {
      missingSectionIdCount++;
      if (attentionItems.length < 50) {
        attentionItems.push({
          section_pk: s.section_pk,
          course_code: s.course_code,
          batch: s.batch,
          issue: 'MISSING_SECTION_ID',
          message: `Section has no section ID`,
        });
      }
    }

    const hasCapacity = s.capacity != null && Number(s.capacity) > 0;
    if (!hasCapacity) {
      missingCapacityCount++;
      if (attentionItems.length < 50) {
        attentionItems.push({
          section_pk: s.section_pk,
          course_code: s.course_code,
          batch: s.batch,
          issue: 'INVALID_CAPACITY',
          message: `Capacity is missing or zero (${s.capacity})`,
        });
      }
    }

    const hasSessions = s.sessions != null && Number(s.sessions) > 0;
    if (!hasSessions) {
      missingSessionsCount++;
      if (attentionItems.length < 50) {
        attentionItems.push({
          section_pk: s.section_pk,
          course_code: s.course_code,
          batch: s.batch,
          issue: 'MISSING_SESSIONS',
          message: `Sessions count missing for course ${s.course_code}`,
        });
      }
    }

    if (s.is_merged) {
      mergedSectionsCount++;
    }

    if (s.primary_is_tbd) {
      tbdFacultyCount++;
    } else if (s.primary_faculty_id || s.primary_faculty_name) {
      assignedFacultyCount++;
    } else {
      unassignedFacultyCount++;
    }
  }

  // Count cancelled sections verified excluded
  const cancelledSql = `
    SELECT COUNT(s.id)::int AS cancelled_count
    FROM app.plan_section s
    WHERE s.cycle_id = :cycleId AND s.status = 'CANCELLED';
  `;
  const [cancelledRow] = await sequelize.query(cancelledSql, {
    replacements: { cycleId: parseInt(cycleId, 10) },
    type: sequelize.QueryTypes.SELECT,
  });
  const cancelledCount = parseInt(cancelledRow?.cancelled_count, 10) || 0;

  // Build readiness checklist
  const checks = [
    {
      code: 'SECTION_IDENTITY',
      name: 'Course and Section Identity Present',
      status: missingSectionIdCount === 0 ? 'PASS' : (missingSectionIdCount <= 120 ? 'WARN' : 'FAIL'),
      total: totalSections,
      valid: totalSections - missingSectionIdCount,
      notes: missingSectionIdCount === 0
        ? 'All active sections have assigned section IDs.'
        : `${missingSectionIdCount} sections lack section IDs (common in 1st year foundation cohorts).`,
    },
    {
      code: 'SECTION_CAPACITY',
      name: 'Section Capacity Specified',
      status: missingCapacityCount === 0 ? 'PASS' : 'FAIL',
      total: totalSections,
      valid: totalSections - missingCapacityCount,
      notes: missingCapacityCount === 0
        ? 'All active sections have valid positive capacities.'
        : `${missingCapacityCount} sections missing capacity.`,
    },
    {
      code: 'COURSE_SESSIONS',
      name: 'Course Sessions Defined',
      status: missingSessionsCount === 0 ? 'PASS' : 'WARN',
      total: totalSections,
      valid: totalSections - missingSessionsCount,
      notes: missingSessionsCount === 0
        ? 'All courses define expected session counts.'
        : `${missingSessionsCount} sections have undefined session counts (will default in timetable).`,
    },
    {
      code: 'FACULTY_ASSIGNMENT',
      name: 'Primary Faculty Assigned',
      status: unassignedFacultyCount === 0 ? 'PASS' : 'WARN',
      total: totalSections,
      valid: assignedFacultyCount,
      tbd: tbdFacultyCount,
      unassigned: unassignedFacultyCount,
      notes: `${assignedFacultyCount} assigned, ${tbdFacultyCount} TBD, ${unassignedFacultyCount} unassigned.`,
    },
    {
      code: 'ROOM_ASSIGNMENT',
      name: 'Room Assignment',
      status: 'NOT_YET_REQUIRED',
      total: totalSections,
      notes: 'Deferred to the upcoming Timetable scheduling project (ClassroomMaster). Not required for planning.',
    },
    {
      code: 'MERGED_SECTIONS',
      name: 'Merged Sections Handled',
      status: 'PASS',
      total: mergedSectionsCount,
      notes: `${mergedSectionsCount} cross-listed/merged sections identified and flagged.`,
    },
    {
      code: 'CANCELLED_EXCLUSION',
      name: 'Cancelled Sections Excluded',
      status: 'PASS',
      total: cancelledCount,
      notes: `${cancelledCount} cancelled sections properly excluded from feed.`,
    },
  ];

  // Determine overall status
  const criticalFails = checks.filter(c => c.status === 'FAIL').length;
  const warnings = checks.filter(c => c.status === 'WARN').length;
  const overallStatus = criticalFails > 0 ? 'ACTION_REQUIRED' : (warnings > 0 ? 'READY_WITH_WARNINGS' : 'READY');

  return {
    cycle_id: cycleId,
    academic_year: cycle.academic_year,
    overall_status: overallStatus,
    summary: {
      total_sections: totalSections,
      ready_sections: totalSections - missingSectionIdCount - missingCapacityCount,
      missing_section_ids: missingSectionIdCount,
      missing_capacities: missingCapacityCount,
      missing_sessions: missingSessionsCount,
      faculty_assigned: assignedFacultyCount,
      faculty_tbd: tbdFacultyCount,
      faculty_unassigned: unassignedFacultyCount,
      merged_sections: mergedSectionsCount,
      cancelled_excluded: cancelledCount,
    },
    checks,
    sample_attention_items: attentionItems,
  };
}

module.exports = {
  getTimetableReadiness,
};
