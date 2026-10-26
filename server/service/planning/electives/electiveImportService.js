// server/service/planning/electives/electiveImportService.js
'use strict';

const { Op, QueryTypes } = require('sequelize');
const { assertEditable } = require('../workflow/stageGuard');
const { bumpVersion } = require('../workflow/stageService');
const { logAudit, logChangeSet } = require('../auditLogger');
const { normalizeSemester } = require('../normalizers');
const { appliesToStudent } = require('../crosslist/conflictIndex');
const { registerStageExport, addTableSheet } = require('../workflow/exportKit');
const { getCycleAcademicYear } = require('../planningConfig');

function getUserId(user) {
  if (!user) return null;
  return user.userId ? parseInt(user.userId, 10) : (user.id ? parseInt(user.id, 10) : null);
}

/**
 * Stages elective selection rows for validation and preview.
 *
 * @param {number} cycleId
 * @param {array} rows - Parsed rows from sheet/xlsx
 * @param {string} source - 'GOOGLE_SHEET' or 'XLSX'
 * @param {object} user
 * @returns {Promise<{importId: number, rowCount: number}>}
 */
async function stageImport(cycleId, rows, source, user = null) {
  await assertEditable(cycleId, 'ELECTIVES');

  const { PlanCycle, PlanElectiveImport, PlanElectiveSelection } = require('../../../models/planning');
  const sequelize = PlanElectiveImport.sequelize;

  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const error = new Error(`Cycle ${cycleId} not found`);
    error.status = 404;
    throw error;
  }

  if (!Array.isArray(rows) || rows.length === 0) {
    const error = new Error('rows array is required and must not be empty');
    error.status = 400;
    throw error;
  }

  const userId = getUserId(user);

  // Create import record
  const importRecord = await PlanElectiveImport.create({
    cycle_id: cycleId,
    source,
    status: 'STAGED',
    row_count: rows.length,
    summary: {},
    created_by: userId,
  });

  // Insert selection rows with raw JSON
  const selectionRows = rows.map(row => ({
    import_id: importRecord.id,
    student_id: row.student_id,
    batch: row.batch,
    course_code: row.course_code,
    credits: row.credits,
    academic_year: row.academic_year,
    semester: row.semester,
    year: row.year,
    row_status: 'PENDING',
    message: null,
    allocation_id: null,
    applied: false,
    raw: row,
  }));

  await PlanElectiveSelection.bulkCreate(selectionRows);

  return {
    importId: importRecord.id,
    rowCount: rows.length,
  };
}

/**
 * Validates all staged selection rows.
 *
 * @param {number} importId
 * @returns {Promise<{validated: number, summary: object}>}
 */
async function validateImport(importId) {
  const { PlanElectiveImport, PlanElectiveSelection, PlanAllocation, PlanCourseDecision, StudentsMajorMinor, PlanCrossListingRule } = require('../../../models/planning');
  const sequelize = PlanElectiveSelection.sequelize;

  const importRecord = await PlanElectiveImport.findByPk(importId);
  if (!importRecord) {
    const error = new Error(`Import ${importId} not found`);
    error.status = 404;
    throw error;
  }

  const cycleId = importRecord.cycle_id;
  const cycle = await require('../../../models/planning').PlanCycle.findByPk(cycleId);
  const annexureAY = getCycleAcademicYear(cycle);

  // Load all selections for this import
  const selections = await PlanElectiveSelection.findAll({
    where: { import_id: importId },
    raw: true,
  });

  // Load all students for validation
  const allStudents = await StudentsMajorMinor.findAll({
    where: {},
    raw: true,
  });
  const studentMap = new Map(allStudents.map(s => [s.student_id, s]));

  // Load existing allocations for all students in the import
  const studentIds = [...new Set(selections.map(s => s.student_id))];
  const existingAllocations = await PlanAllocation.findAll({
    where: {
      cycle_id: cycleId,
      student_id: { [Op.in]: studentIds },
      alloc_class: 'ELECTIVE',
    },
    raw: true,
  });

  // Group allocations by student
  const allocationMap = new Map();
  existingAllocations.forEach(alloc => {
    if (!allocationMap.has(alloc.student_id)) {
      allocationMap.set(alloc.student_id, []);
    }
    allocationMap.get(alloc.student_id).push(alloc);
  });

  // Load course decisions
  const decisions = await PlanCourseDecision.findAll({
    where: { cycle_id: cycleId },
    raw: true,
  });
  const decisionMap = new Map();
  decisions.forEach(d => {
    const key = `${d.batch}-${d.semester_norm}-${d.course_code}`;
    decisionMap.set(key, d);
  });

  // Load negative cross-listing rules
  const rules = await PlanCrossListingRule.findAll({
    where: {
      cycle_id: cycleId,
      status: 'ACTIVE',
    },
    raw: true,
  });

  // Track duplicates within the import
  const seenKeys = new Set();
  const duplicates = new Set();

  // Validate each row
  for (const selection of selections) {
    const { raw } = selection;
    const status = validateRow(
      raw,
      studentMap,
      allocationMap,
      decisionMap,
      rules,
      annexureAY,
      selections,
      seenKeys,
      duplicates,
    );

    await PlanElectiveSelection.update(
      {
        row_status: status.status,
        message: status.message,
      },
      {
        where: { id: selection.id },
      }
    );
  }

  // Compute summary
  const summary = await PlanElectiveSelection.findAll({
    where: { import_id: importId },
    attributes: ['row_status', [sequelize.fn('COUNT', '*'), 'count']],
    group: ['row_status'],
    raw: true,
  });

  const summaryMap = {};
  summary.forEach(s => {
    summaryMap[s.row_status] = parseInt(s.count, 10);
  });

  await PlanElectiveImport.update(
    { summary: summaryMap },
    { where: { id: importId } }
  );

  return {
    validated: selections.length,
    summary: summaryMap,
  };
}

/**
 * Validates a single selection row.
 */
function validateRow(
  row,
  studentMap,
  allocationMap,
  decisionMap,
  rules,
  annexureAY,
  allSelections,
  seenKeys,
  duplicates
) {
  const studentId = row.student_id?.trim();
  const batch = row.batch?.trim();
  const courseCode = row.course_code?.trim().toUpperCase();
  const credits = row.credits;
  const academicYear = row.academic_year?.trim();
  const semester = row.semester?.trim();
  const semesterNorm = normalizeSemester(semester);

  // Check for duplicate in import
  const key = `${studentId}-${courseCode}-${semesterNorm}`;
  if (seenKeys.has(key)) {
    duplicates.add(key);
    return { status: 'DUPLICATE', message: 'Duplicate student+course in import' };
  }
  seenKeys.add(key);

  // NO_STUDENT
  if (!studentMap.has(studentId)) {
    return { status: 'NO_STUDENT', message: 'Student not found in StudentsMajorMinor' };
  }

  // INVALID - blank or credits not numeric
  if (!studentId || !batch || !courseCode || !semester) {
    return { status: 'INVALID', message: 'Missing required field' };
  }

  if (credits !== undefined && credits !== null && credits !== '' && isNaN(parseFloat(credits))) {
    return { status: 'INVALID', message: 'Credits must be numeric' };
  }

  // Academic year must match cycle's Annexure AY
  if (academicYear && academicYear !== annexureAY) {
    return { status: 'INVALID', message: `Academic year must be ${annexureAY}` };
  }

  // NOT_ELIGIBLE - no ELIGIBLE/SELECTED allocation row
  const studentAllocations = allocationMap.get(studentId) || [];
  const hasEligible = studentAllocations.some(
    a => a.course_code === courseCode && a.semester_norm === semesterNorm && a.status === 'ELIGIBLE'
  );
  const hasSelected = studentAllocations.some(
    a => a.course_code === courseCode && a.semester_norm === semesterNorm && a.status === 'SELECTED'
  );

  if (!hasEligible && !hasSelected) {
    return { status: 'NOT_ELIGIBLE', message: 'No ELIGIBLE allocation row for this student+course+semester' };
  }

  // COURSE_DROPPED
  const decisionKey = `${batch}-${semesterNorm}-${courseCode}`;
  const decision = decisionMap.get(decisionKey);
  if (decision && (decision.decision === 'DROPPED' || decision.decision === 'FROZEN')) {
    return { status: 'COURSE_DROPPED', message: `Course is ${decision.decision}` };
  }

  // NEGATIVE_CONFLICT (R4)
  const student = studentMap.get(studentId);
  const studentAllocatedCourses = studentAllocations
    .filter(a => a.status === 'ALLOCATED' || a.status === 'SELECTED' || a.status === 'FORCED')
    .map(a => a.course_code);

  for (const rule of rules) {
    const mainCode = rule.course_code.toUpperCase();
    const conflicts = rule.conflict_codes || [];

    // Check if rule applies to this student
    const applies = appliesToStudent(
      { batch: rule.batch, major: rule.major, minor: rule.minor, status: 'ACTIVE' },
      student
    );

    if (!applies) continue;

    // Check if course is in conflict set
    if (conflicts.includes(courseCode) || mainCode === courseCode) {
      // Check if student has conflicting courses
      const conflictingWith = conflicts.filter(c => studentAllocatedCourses.includes(c));
      if (mainCode !== courseCode && studentAllocatedCourses.includes(mainCode)) {
        conflictingWith.push(mainCode);
      }

      if (conflictingWith.length > 0) {
        return {
          status: 'NEGATIVE_CONFLICT',
          message: `Conflicts with: ${conflictingWith.join(', ')}`
        };
      }
    }
  }

  // Check intra-file conflicts
  const otherSelections = allSelections.filter(
    s => s.student_id === studentId && s.id !== row.id
  );
  for (const other of otherSelections) {
    const otherCode = other.course_code?.trim().toUpperCase();
    const otherSemester = normalizeSemester(other.semester);

    if (otherSemester !== semesterNorm) continue;

    for (const rule of rules) {
      const mainCode = rule.course_code.toUpperCase();
      const conflicts = rule.conflict_codes || [];

      if (conflicts.includes(courseCode) && conflicts.includes(otherCode)) {
        return {
          status: 'NEGATIVE_CONFLICT',
          message: `Intra-file conflict with ${otherCode}`
        };
      }
      if (mainCode === courseCode && conflicts.includes(otherCode)) {
        return {
          status: 'NEGATIVE_CONFLICT',
          message: `Intra-file conflict with ${otherCode}`
        };
      }
      if (mainCode === otherCode && conflicts.includes(courseCode)) {
        return {
          status: 'NEGATIVE_CONFLICT',
          message: `Intra-file conflict with ${otherCode}`
        };
      }
    }
  }

  return { status: 'MATCHED', message: null };
}

/**
 * Returns preview of staged import with counts and sample rows.
 *
 * @param {number} importId
 * @returns {Promise<object>}
 */
async function previewImport(importId) {
  const { PlanElectiveImport, PlanElectiveSelection } = require('../../../models/planning');
  const sequelize = PlanElectiveSelection.sequelize;

  const importRecord = await PlanElectiveImport.findByPk(importId);
  if (!importRecord) {
    const error = new Error(`Import ${importId} not found`);
    error.status = 404;
    throw error;
  }

  // Get summary
  const summary = importRecord.summary || {};

  // Get sample rows per status (max 5 each)
  const statusCounts = Object.keys(summary);
  const samples = {};

  for (const status of statusCounts) {
    const rows = await PlanElectiveSelection.findAll({
      where: { import_id: importId, row_status: status },
      limit: 5,
      raw: true,
    });
    samples[status] = rows.map(r => ({
      student_id: r.student_id,
      batch: r.batch,
      course_code: r.course_code,
      credits: r.credits,
      semester: r.semester,
      message: r.message,
    }));
  }

  return {
    importId,
    status: importRecord.status,
    rowCount: importRecord.row_count,
    summary,
    samples,
  };
}

/**
 * Commits matched rows, updating allocations to SELECTED.
 *
 * @param {number} importId
 * @param {object} user
 * @param {object} options - { includeStatuses: ['MATCHED'] }
 * @returns {Promise<{applied: number, reverted: number}>}
 */
async function commitImport(importId, user = null, options = {}) {
  await assertEditable(cycleId, 'ELECTIVES');

  const { PlanElectiveImport, PlanElectiveSelection, PlanAllocation } = require('../../../models/planning');
  const sequelize = PlanElectiveImport.sequelize;

  const importRecord = await PlanElectiveImport.findByPk(importId);
  if (!importRecord) {
    const error = new Error(`Import ${importId} not found`);
    error.status = 404;
    throw error;
  }

  const cycleId = importRecord.cycle_id;
  const userId = getUserId(user);
  const includeStatuses = options.includeStatuses || ['MATCHED'];

  // Revert prior selections for the same scope (unless FORCED)
  const priorSelections = await PlanElectiveSelection.findAll({
    where: {
      cycle_id: cycleId,
      status: 'COMMITTED',
      applied: true,
    },
    include: [{ model: PlanElectiveImport, as: 'import' }],
    raw: false,
  });

  let revertedCount = 0;
  for (const prior of priorSelections) {
    if (prior.import_id === importId) continue; // Skip current import

    const priorRaw = prior.raw || {};
    const priorStudentId = priorRaw.student_id;
    const priorCourseCode = priorRaw.course_code?.toUpperCase();
    const priorSemester = priorRaw.semester;

    // Revert to ELIGIBLE (unless FORCED)
    await PlanAllocation.update(
      {
        status: 'ELIGIBLE',
        status_reason: 'Reverted on re-import',
        locked: false,
        decided_by: userId,
        decided_at: new Date(),
      },
      {
        where: {
          cycle_id: cycleId,
          student_id: priorStudentId,
          course_code: priorCourseCode,
          semester: priorSemester,
          alloc_class: 'ELECTIVE',
          status: { [Op.in]: ['SELECTED'] }, // Don't revert FORCED
        },
      }
    );
    revertedCount++;
  }

  // Apply matched rows
  const matchedSelections = await PlanElectiveSelection.findAll({
    where: {
      import_id: importId,
      row_status: { [Op.in]: includeStatuses },
    },
    raw: true,
  });

  let appliedCount = 0;
  for (const selection of matchedSelections) {
    const { raw } = selection;
    const studentId = raw.student_id;
    const courseCode = raw.course_code?.toUpperCase();
    const semester = raw.semester;
    const semesterNorm = normalizeSemester(semester);

    // Update allocation to SELECTED
    const [updated] = await PlanAllocation.update(
      {
        status: 'SELECTED',
        status_reason: 'Student selection from import',
        locked: true,
        selection_id: selection.id,
        decided_by: userId,
        decided_at: new Date(),
      },
      {
        where: {
          cycle_id: cycleId,
          student_id,
          course_code,
          semester_norm,
          alloc_class: 'ELECTIVE',
          status: { [Op.in]: ['ELIGIBLE', 'SELECTED'] },
        },
        returning: true,
      }
    );

    if (updated > 0) {
      await PlanElectiveSelection.update(
        { applied: true },
        { where: { id: selection.id } }
      );
      appliedCount++;
    }
  }

  // Mark import as committed
  await PlanElectiveImport.update(
    { status: 'COMMITTED', committed_by: userId, committed_at: new Date() },
    { where: { id: importId } }
  );

  await bumpVersion(cycleId, 'ELECTIVES');

  await logChangeSet({
    cycleId,
    changeSetId: `electives-import-${importId}`,
    actor: user,
    operationType: 'COMMIT_ELECTIVE_IMPORT',
    reason: 'Committed elective selections from import',
    affectedCount: appliedCount,
    metadata: { reverted: revertedCount, importId },
  });

  return { applied: appliedCount, reverted: revertedCount };
}

/**
 * Discards a staged import.
 *
 * @param {number} importId
 * @returns {Promise<{discarded: boolean}>}
 */
async function discardImport(importId) {
  const { PlanElectiveImport, PlanElectiveSelection } = require('../../../models/planning');

  const importRecord = await PlanElectiveImport.findByPk(importId);
  if (!importRecord) {
    const error = new Error(`Import ${importId} not found`);
    error.status = 404;
    throw error;
  }

  if (importRecord.status === 'COMMITTED') {
    const error = new Error('Cannot discard a committed import');
    error.status = 409;
    error.code = 'IMPORT_COMMITTED';
    throw error;
  }

  // Mark as discarded
  await PlanElectiveImport.update(
    { status: 'DISCARDED' },
    { where: { id: importId } }
  );

  return { discarded: true };
}

/**
 * Gets import details with rows filtered by status.
 *
 * @param {number} importId
 * @param {string} status - optional filter
 * @returns {Promise<object>}
 */
async function getImport(importId, status = null) {
  const { PlanElectiveImport, PlanElectiveSelection } = require('../../../models/planning');

  const importRecord = await PlanElectiveImport.findByPk(importId);
  if (!importRecord) {
    const error = new Error(`Import ${importId} not found`);
    error.status = 404;
    throw error;
  }

  const whereClause = { import_id: importId };
  if (status) {
    whereClause.row_status = status;
  }

  const rows = await PlanElectiveSelection.findAll({
    where: whereClause,
    raw: true,
  });

  return {
    import: importRecord,
    rows,
  };
}

module.exports = {
  stageImport,
  validateImport,
  previewImport,
  commitImport,
  discardImport,
  getImport,
};

// Register export for staged import rows
registerStageExport('ELECTIVE_IMPORT', async (cycle, query, wb, stage) => {
  const { PlanElectiveImport, PlanElectiveSelection } = require('../../../models/planning');
  const sequelize = PlanElectiveSelection.sequelize;

  const importId = query.importId;

  if (!importId) {
    throw new Error('importId query parameter is required for ELECTIVE_IMPORT export');
  }

  const importRecord = await PlanElectiveImport.findByPk(importId);
  if (!importRecord) {
    throw new Error(`Import ${importId} not found`);
  }

  const rows = await PlanElectiveSelection.findAll({
    where: { import_id: importId },
    order: [['id', 'ASC']],
    raw: true,
  });

  await addTableSheet(wb, 'Import Staged Rows', [
    { header: 'Student ID', key: 'student_id', width: 15 },
    { header: 'Batch', key: 'batch', width: 10 },
    { header: 'Course Code', key: 'course_code', width: 15 },
    { header: 'Credits', key: 'credits', width: 10 },
    { header: 'Academic Year', key: 'academic_year', width: 15 },
    { header: 'Semester', key: 'semester', width: 12 },
    { header: 'Year', key: 'year', width: 8 },
    { header: 'Row Status', key: 'row_status', width: 15 },
    { header: 'Message', key: 'message', width: 40 },
    { header: 'Applied', key: 'applied', width: 10 },
  ], rows.map(row => ({
      student_id: row.student_id,
      batch: row.batch,
      course_code: row.course_code,
      credits: row.credits,
      academic_year: row.academic_year,
      semester: row.semester,
      year: row.year,
      row_status: row.row_status,
      message: row.message || '',
      applied: row.applied ? 'Yes' : 'No',
  })));

  return { name: `Elective Import ${importId} - Staged Rows` };
});
