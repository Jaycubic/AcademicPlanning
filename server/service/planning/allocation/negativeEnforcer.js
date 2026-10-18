// server/service/planning/allocation/negativeEnforcer.js
'use strict';

const { Op } = require('sequelize');
const { buildIndex } = require('../crosslist/conflictIndex');
const { normalizeCourseCode } = require('../crosslist/ruleParser');

/**
 * Pure function: resolves cross-listing conflicts and historical prerequisites for a single student.
 *
 * Rules:
 * - R1: Core is NEVER ruled out. Core vs Core stays ALLOCATED, flagged in conflict_with.
 * - Core vs Elective: Elective becomes BLOCKED_NEGATIVE.
 * - Elective vs Elective: Both stay ELIGIBLE, conflict_with set.
 * - History: If conflicting course was completed in past: Elective blocked, Core only flagged.
 * - R3: Locked rows are NEVER mutated.
 *
 * @param {object} student - { student_id, batch, major, secondaryMajor, minor }
 * @param {Array<object>} allocationRows - Student's rows in plan_allocation
 * @param {Set<string>|string[]} historyCourseCodes - Passed/enrolled course codes from degree audit
 * @param {object} conflictIndex - Built from active rules
 * @returns {Array<object>} Modified allocation rows
 */
function resolveStudentConflicts(student, allocationRows = [], historyCourseCodes = new Set(), conflictIndex) {
  if (!allocationRows || allocationRows.length === 0) return [];

  const conflictMap = conflictIndex.buildStudentConflictMap(student);

  // Normalize history set
  const historySet = new Set(
    Array.from(historyCourseCodes || []).map(normalizeCourseCode).filter(Boolean)
  );

  // Work on deep copies or direct objects
  const rows = allocationRows.map(r => ({
    ...r,
    course_code: normalizeCourseCode(r.course_code),
    conflict_with: Array.isArray(r.conflict_with) ? [...r.conflict_with] : [],
    status_reason: r.status_reason || null,
  }));

  // Helper to add conflict code uniquely
  const addConflictWith = (row, otherCode) => {
    if (!row.conflict_with.includes(otherCode)) {
      row.conflict_with.push(otherCode);
    }
  };

  // 1. History Check (past completed/enrolled courses)
  if (historySet.size > 0) {
    for (const row of rows) {
      if (row.locked) continue;

      const opposingCodes = conflictMap.get(row.course_code);
      if (!opposingCodes) continue;

      for (const histCode of historySet) {
        if (opposingCodes.has(histCode)) {
          addConflictWith(row, histCode);

          if (row.alloc_class === 'CORE') {
            // Core stays ALLOCATED (Rule R1)
            row.status = 'ALLOCATED';
          } else {
            // Elective is blocked
            row.status = 'BLOCKED_NEGATIVE';
            row.status_reason = `Blocked by previously completed course ${histCode}`;
          }
        }
      }
    }
  }

  // 2. Intra-cycle Course Conflicts
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      const rowA = rows[i];
      const rowB = rows[j];

      const opposingCodes = conflictMap.get(rowA.course_code);
      if (!opposingCodes || !opposingCodes.has(rowB.course_code)) {
        continue; // No conflict between these two courses
      }

      const codeA = rowA.course_code;
      const codeB = rowB.course_code;

      // Both are CORE (R1)
      if (rowA.alloc_class === 'CORE' && rowB.alloc_class === 'CORE') {
        if (!rowA.locked) {
          rowA.status = 'ALLOCATED';
          addConflictWith(rowA, codeB);
          if (rowA.conflict_ack === undefined) rowA.conflict_ack = false;
        }
        if (!rowB.locked) {
          rowB.status = 'ALLOCATED';
          addConflictWith(rowB, codeA);
          if (rowB.conflict_ack === undefined) rowB.conflict_ack = false;
        }
      }
      // Core (rowA) vs Elective (rowB)
      else if (rowA.alloc_class === 'CORE' && rowB.alloc_class === 'ELECTIVE') {
        if (!rowA.locked) {
          rowA.status = 'ALLOCATED';
          addConflictWith(rowA, codeB);
        }
        if (!rowB.locked) {
          rowB.status = 'BLOCKED_NEGATIVE';
          rowB.status_reason = `Blocked by core course ${codeA}`;
          addConflictWith(rowB, codeA);
        }
      }
      // Elective (rowA) vs Core (rowB)
      else if (rowA.alloc_class === 'ELECTIVE' && rowB.alloc_class === 'CORE') {
        if (!rowA.locked) {
          rowA.status = 'BLOCKED_NEGATIVE';
          rowA.status_reason = `Blocked by core course ${codeB}`;
          addConflictWith(rowA, codeB);
        }
        if (!rowB.locked) {
          rowB.status = 'ALLOCATED';
          addConflictWith(rowB, codeA);
        }
      }
      // Elective vs Elective
      else {
        // Both stay ELIGIBLE; student will choose one later in electives stage
        if (!rowA.locked) {
          if (rowA.status !== 'BLOCKED_NEGATIVE') {
            rowA.status = 'ELIGIBLE';
          }
          addConflictWith(rowA, codeB);
        }
        if (!rowB.locked) {
          if (rowB.status !== 'BLOCKED_NEGATIVE') {
            rowB.status = 'ELIGIBLE';
          }
          addConflictWith(rowB, codeA);
        }
      }
    }
  }

  return rows;
}

/**
 * Enforces negative cross-listing rules and past degree history across all students in the cycle.
 * Streams/batches in chunks of 2,000 students.
 *
 * @param {object} params
 * @param {number} params.cycleId
 * @param {boolean} [params.excludeCompleted]
 * @param {Function} [params.onProgress]
 * @returns {Promise<{ totalStudents: number, blockedElectives: number, coreConflicts: number }>}
 */
async function enforceNegativeCrossListing(params) {
  const { cycleId, excludeCompleted = true, onProgress } = params;

  const { PlanCrossListingRule, PlanAllocation } = require('../../../models/planning');
  const StudentsMajorMinor = require('../../../models/StudentsMajorMinor');
  const DegreeProgressAudit = require('../../../models/DegreeProgressAudit');
  const sequelize = PlanAllocation.sequelize;

  // 1. Load active cycle rules
  const activeRules = await PlanCrossListingRule.findAll({
    where: { cycle_id: cycleId, status: 'ACTIVE' },
    raw: true,
  });

  const conflictIndex = buildIndex(activeRules);

  // 2. Fetch distinct students present in plan_allocation for this cycle
  const studentRows = await PlanAllocation.findAll({
    attributes: [
      [sequelize.fn('DISTINCT', sequelize.col('student_id')), 'student_id'],
      'batch',
    ],
    where: { cycle_id: cycleId },
    raw: true,
  });

  const totalStudents = studentRows.length;
  if (totalStudents === 0) {
    return { totalStudents: 0, blockedElectives: 0, coreConflicts: 0 };
  }

  const studentBatchMap = new Map();
  for (const s of studentRows) {
    studentBatchMap.set(s.student_id, s.batch);
  }

  const allStudentIds = Array.from(studentBatchMap.keys());

  // 3. Process in chunks of 2,000 students
  const CHUNK_SIZE = 2000;
  let blockedElectivesTotal = 0;
  let coreConflictsTotal = 0;

  for (let i = 0; i < allStudentIds.length; i += CHUNK_SIZE) {
    const chunkIds = allStudentIds.slice(i, i + CHUNK_SIZE);

    // Fetch major/minor declaration details
    const studentProfiles = await StudentsMajorMinor.findAll({
      where: { student_id: { [Op.in]: chunkIds } },
      attributes: ['student_id', 'batch', 'major', 'secondary_major', 'minor'],
      raw: true,
    });

    const profileMap = new Map();
    for (const p of studentProfiles) {
      profileMap.set(p.student_id, {
        student_id: p.student_id,
        batch: p.batch,
        major: p.major,
        secondaryMajor: p.secondary_major,
        minor: p.minor,
      });
    }

    // Fetch history from DegreeProgressAudit if excludeCompleted
    const historyMap = new Map();
    if (excludeCompleted) {
      const historyRows = await DegreeProgressAudit.findAll({
        where: {
          student_id: { [Op.in]: chunkIds },
          enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] },
        },
        attributes: ['student_id', 'course_code', 'grade_result'],
        raw: true,
      });

      for (const hr of historyRows) {
        const grade = typeof hr.grade_result === 'string' ? hr.grade_result.trim().toLowerCase() : '';
        const isPass = grade === 'pass';
        const isEnrolled = hr.grade_result === null || hr.grade_result === '';

        if (isPass || isEnrolled) {
          if (!historyMap.has(hr.student_id)) {
            historyMap.set(hr.student_id, new Set());
          }
          historyMap.get(hr.student_id).add(normalizeCourseCode(hr.course_code));
        }
      }
    }

    // Fetch allocation rows for this chunk
    const allocations = await PlanAllocation.findAll({
      where: {
        cycle_id: cycleId,
        student_id: { [Op.in]: chunkIds },
      },
    });

    // Group allocations by student
    const allocByStudent = new Map();
    for (const alloc of allocations) {
      if (!allocByStudent.has(alloc.student_id)) {
        allocByStudent.set(alloc.student_id, []);
      }
      allocByStudent.get(alloc.student_id).push(alloc);
    }

    // Resolve conflicts per student and prepare updates
    const updates = [];

    for (const studentId of chunkIds) {
      const stuProfile = profileMap.get(studentId) || {
        student_id: studentId,
        batch: studentBatchMap.get(studentId),
      };
      const studentAllocations = allocByStudent.get(studentId) || [];
      const studentHistory = historyMap.get(studentId) || new Set();

      const resolved = resolveStudentConflicts(
        stuProfile,
        studentAllocations.map(a => a.toJSON()),
        studentHistory,
        conflictIndex
      );

      for (let idx = 0; idx < studentAllocations.length; idx++) {
        const original = studentAllocations[idx];
        const res = resolved[idx];

        if (original.locked) continue;

        let changed = false;
        if (original.status !== res.status) {
          original.status = res.status;
          original.status_reason = res.status_reason;
          changed = true;
        }

        const origConflicts = (original.conflict_with || []).join(',');
        const nextConflicts = (res.conflict_with || []).join(',');
        if (origConflicts !== nextConflicts) {
          original.conflict_with = res.conflict_with;
          changed = true;
        }

        if (original.conflict_ack !== res.conflict_ack && res.conflict_ack !== undefined) {
          original.conflict_ack = res.conflict_ack;
          changed = true;
        }

        if (changed) {
          original.updated_at = new Date();
          updates.push(original);
        }

        if (res.status === 'BLOCKED_NEGATIVE') {
          blockedElectivesTotal++;
        }
        if (res.alloc_class === 'CORE' && res.conflict_with.length > 0) {
          coreConflictsTotal++;
        }
      }
    }

    // Bulk save changed rows in this chunk
    if (updates.length > 0) {
      for (const u of updates) {
        await u.save();
      }
    }

    if (typeof onProgress === 'function') {
      const pct = Math.round((Math.min(i + CHUNK_SIZE, allStudentIds.length) / allStudentIds.length) * 100);
      onProgress(pct);
    }
  }

  return {
    totalStudents,
    blockedElectives: blockedElectivesTotal,
    coreConflicts: coreConflictsTotal,
  };
}

module.exports = {
  resolveStudentConflicts,
  enforceNegativeCrossListing,
};
