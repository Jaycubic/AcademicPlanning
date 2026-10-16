'use strict';

const sequelize = require('../../../config/connection');
const { QueryTypes } = require('sequelize');
const { addStreamedTableSheet, registerStageExport } = require('./exportKit');

async function* queryRows(sql, cycleId) {
  const limit = 5000;
  let offset = 0;
  while (true) {
    const rows = await sequelize.query(`${sql}\nLIMIT :limit OFFSET :offset`, {
      replacements: { cycleId, limit, offset },
      type: QueryTypes.SELECT,
    });
    for (const row of rows) yield row;
    if (rows.length < limit) return;
    offset += limit;
  }
}

registerStageExport('SECTIONING', async (cycle, _query, workbook) => {
  const rows = queryRows(
    `SELECT
       o.batch,
       o.semester,
       o.course_code,
       o.course_title,
       o.source AS offering_source,
       o.demand_count,
       o.capacity_resolved,
       s.section_id,
       s.seq AS section_sequence,
       s.capacity AS section_capacity,
       s.enrolled,
       s.status AS section_status,
       s.source AS section_source
     FROM app.plan_offering o
     LEFT JOIN app.plan_section s
       ON s.offering_id = o.id
       AND s.status = 'ACTIVE'
     WHERE o.cycle_id = :cycleId
       AND o.status = 'ACTIVE'
     ORDER BY o.batch, o.semester, o.course_code, s.seq`,
    cycle.id
  );
  await addStreamedTableSheet(workbook, 'Sections', [
    { header: 'Batch', key: 'batch' },
    { header: 'Semester', key: 'semester' },
    { header: 'Course', key: 'course_code' },
    { header: 'Title', key: 'course_title' },
    { header: 'Offering source', key: 'offering_source' },
    { header: 'Demand', key: 'demand_count', numFmt: '0' },
    { header: 'Capacity / section', key: 'capacity_resolved', numFmt: '0' },
    { header: 'Section ID', key: 'section_id' },
    { header: 'Sequence', key: 'section_sequence', numFmt: '0' },
    { header: 'Section capacity', key: 'section_capacity', numFmt: '0' },
    { header: 'Enrolled', key: 'enrolled', numFmt: '0' },
    { header: 'Section status', key: 'section_status' },
    { header: 'Section source', key: 'section_source' },
  ], rows);
});

registerStageExport('FACULTY', async (cycle, _query, workbook) => {
  const rows = queryRows(
    `SELECT
       s.batch,
       s.semester,
       s.course_code,
       o.course_title,
       s.section_id,
       s.capacity,
       s.enrolled,
       sf.role AS faculty_role,
       COALESCE(f.name, sf.faculty_name_raw) AS faculty_name,
       sf.employment_type,
       sf.credits AS faculty_credits,
       sf.is_tbd,
       s.status AS section_status
     FROM app.plan_section s
     JOIN app.plan_offering o ON o.id = s.offering_id
     LEFT JOIN app.plan_section_faculty sf ON sf.section_pk = s.id
     LEFT JOIN app.faculty f ON f.id = sf.faculty_id
     WHERE s.cycle_id = :cycleId
       AND s.status = 'ACTIVE'
       AND o.status = 'ACTIVE'
     ORDER BY s.batch, s.semester, s.course_code, s.seq, sf.role`,
    cycle.id
  );
  await addStreamedTableSheet(workbook, 'Faculty assignments', [
    { header: 'Batch', key: 'batch' },
    { header: 'Semester', key: 'semester' },
    { header: 'Course', key: 'course_code' },
    { header: 'Title', key: 'course_title' },
    { header: 'Section', key: 'section_id' },
    { header: 'Capacity', key: 'capacity', numFmt: '0' },
    { header: 'Enrolled', key: 'enrolled', numFmt: '0' },
    { header: 'Role', key: 'faculty_role' },
    { header: 'Faculty', key: 'faculty_name' },
    { header: 'Employment type', key: 'employment_type' },
    { header: 'Credits', key: 'faculty_credits', numFmt: '0.0' },
    { header: 'TBD', key: 'is_tbd' },
    { header: 'Section status', key: 'section_status' },
  ], rows);

  const submissions = queryRows(
    `SELECT
       d.description AS department,
       ps.status,
       ps.submitted_at,
       ps.reviewed_at,
       ps.review_note
     FROM app.plan_submission ps
     LEFT JOIN app.department d ON d.id = ps.department_id
     WHERE ps.cycle_id = :cycleId
     ORDER BY d.description`,
    cycle.id
  );
  await addStreamedTableSheet(workbook, 'Department approvals', [
    { header: 'Department', key: 'department' },
    { header: 'Status', key: 'status' },
    { header: 'Submitted at', key: 'submitted_at', numFmt: 'yyyy-mm-dd hh:mm' },
    { header: 'Reviewed at', key: 'reviewed_at', numFmt: 'yyyy-mm-dd hh:mm' },
    { header: 'Review note', key: 'review_note', width: 40 },
  ], submissions);
});

registerStageExport('FINAL', async (cycle, _query, workbook) => {
  const offerings = queryRows(
    `SELECT
       batch,
       semester,
       course_code,
       course_title,
       department,
       school,
       demand_count,
       capacity_resolved,
       source,
       status
     FROM app.plan_offering
     WHERE cycle_id = :cycleId
     ORDER BY batch, semester, course_code`,
    cycle.id
  );
  await addStreamedTableSheet(workbook, 'Final offerings', [
    { header: 'Batch', key: 'batch' },
    { header: 'Semester', key: 'semester' },
    { header: 'Course', key: 'course_code' },
    { header: 'Title', key: 'course_title' },
    { header: 'Department', key: 'department' },
    { header: 'School', key: 'school' },
    { header: 'Demand', key: 'demand_count', numFmt: '0' },
    { header: 'Capacity', key: 'capacity_resolved', numFmt: '0' },
    { header: 'Source', key: 'source' },
    { header: 'Status', key: 'status' },
  ], offerings);

  const sections = queryRows(
    `SELECT
       s.batch,
       s.semester,
       s.course_code,
       o.course_title,
       s.section_id,
       s.capacity,
       s.enrolled,
       primary_faculty.name AS primary_faculty,
       secondary_faculty.name AS secondary_faculty,
       s.remark,
       s.source AS section_source
     FROM app.plan_section s
     JOIN app.plan_offering o ON o.id = s.offering_id
     LEFT JOIN LATERAL (
       SELECT COALESCE(f.name, sf.faculty_name_raw) AS name
       FROM app.plan_section_faculty sf
       LEFT JOIN app.faculty f ON f.id = sf.faculty_id
       WHERE sf.section_pk = s.id AND sf.role = 'PRIMARY'
       LIMIT 1
     ) primary_faculty ON TRUE
     LEFT JOIN LATERAL (
       SELECT COALESCE(f.name, sf.faculty_name_raw) AS name
       FROM app.plan_section_faculty sf
       LEFT JOIN app.faculty f ON f.id = sf.faculty_id
       WHERE sf.section_pk = s.id AND sf.role = 'SECONDARY'
       LIMIT 1
     ) secondary_faculty ON TRUE
     WHERE s.cycle_id = :cycleId
       AND s.status = 'ACTIVE'
       AND o.status = 'ACTIVE'
     ORDER BY s.batch, s.semester, s.course_code, s.seq`,
    cycle.id
  );
  await addStreamedTableSheet(workbook, 'Final sections', [
    { header: 'Batch', key: 'batch' },
    { header: 'Semester', key: 'semester' },
    { header: 'Course', key: 'course_code' },
    { header: 'Title', key: 'course_title' },
    { header: 'Section', key: 'section_id' },
    { header: 'Capacity', key: 'capacity', numFmt: '0' },
    { header: 'Enrolled', key: 'enrolled', numFmt: '0' },
    { header: 'Primary faculty', key: 'primary_faculty' },
    { header: 'Secondary faculty', key: 'secondary_faculty' },
    { header: 'Remark', key: 'remark' },
    { header: 'Section source', key: 'section_source' },
  ], sections);

  const approvals = queryRows(
    `SELECT
       d.description AS department,
       ps.status,
       ps.submitted_at,
       ps.reviewed_at,
       ps.review_note
     FROM app.plan_submission ps
     LEFT JOIN app.department d ON d.id = ps.department_id
     WHERE ps.cycle_id = :cycleId
     ORDER BY d.description`,
    cycle.id
  );
  await addStreamedTableSheet(workbook, 'Department approvals', [
    { header: 'Department', key: 'department' },
    { header: 'Status', key: 'status' },
    { header: 'Submitted at', key: 'submitted_at', numFmt: 'yyyy-mm-dd hh:mm' },
    { header: 'Reviewed at', key: 'reviewed_at', numFmt: 'yyyy-mm-dd hh:mm' },
    { header: 'Review note', key: 'review_note', width: 40 },
  ], approvals);
});

module.exports = {};
