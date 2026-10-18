// server/service/planning/allocation/negativeEnforcer.js
'use strict';

const { Op } = require('sequelize');
const { buildIndex } = require('../crosslist/conflictIndex');
const { normalizeCourseCode } = require('../crosslist/ruleParser');
const { resolveStudentConflicts } = require('./conflictResolver');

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
  const PgDegreeProgressAudit = require('../../../models/PgDegreeProgressAudit');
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
    const [studentProfiles, undergraduateAuditRows, postgraduateAuditRows] = await Promise.all([
      StudentsMajorMinor.findAll({
        where: { student_id: { [Op.in]: chunkIds } },
        attributes: ['student_id', 'batch', 'major', 'secondary_major', 'minor'],
        raw: true,
      }),
      DegreeProgressAudit.findAll({
        where: { student_id: { [Op.in]: chunkIds } },
        attributes: [
          'student_id', 'class_year', 'major', 'minor', 'course_code',
          'enrollment_status', 'grade_result', 'created_at', 'id',
        ],
        raw: true,
      }),
      PgDegreeProgressAudit.findAll({
        where: { student_id: { [Op.in]: chunkIds } },
        attributes: [
          'student_id', 'class_year', 'major', 'minor', 'course_code',
          'enrollment_status', 'grade_result', 'created_at', 'id',
        ],
        raw: true,
      }),
    ]);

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

    const historyMap = new Map();
    const latestAuditProfile = new Map();
    const combinedAuditRows = [
      ...undergraduateAuditRows.map(row => ({ ...row, sourcePriority: 0 })),
      ...postgraduateAuditRows.map(row => ({ ...row, sourcePriority: 1 })),
    ];
    for (const auditRow of combinedAuditRows) {
      const profile = profileMap.get(auditRow.student_id);
      if (!profile || String(profile.batch || '').trim().toUpperCase()
        !== String(auditRow.class_year || '').trim().toUpperCase()) {
        continue;
      }

      const current = latestAuditProfile.get(auditRow.student_id);
      const currentTime = current ? new Date(current.created_at || 0).getTime() : -Infinity;
      const nextTime = new Date(auditRow.created_at || 0).getTime();
      if (!current || nextTime > currentTime
        || (nextTime === currentTime && auditRow.id > current.id)
        || (nextTime === currentTime && auditRow.id === current.id
          && auditRow.sourcePriority < current.sourcePriority)) {
        latestAuditProfile.set(auditRow.student_id, auditRow);
      }
    }

    const usableProfileValue = value => {
      const normalized = String(value || '').trim();
      return normalized && !['N/A', '#N/A', 'NULL'].includes(normalized.toUpperCase())
        ? normalized
        : null;
    };
    for (const [studentId, auditProfile] of latestAuditProfile) {
      const profile = profileMap.get(studentId);
      profile.major = usableProfileValue(auditProfile.major) || usableProfileValue(profile.major);
      profile.minor = usableProfileValue(auditProfile.minor) || usableProfileValue(profile.minor);
    }

    if (excludeCompleted) {
      for (const historyRow of [...undergraduateAuditRows, ...postgraduateAuditRows]) {
        const status = String(historyRow.enrollment_status || '').trim().toUpperCase();
        if (!['COMPLETED', 'ENROLLED'].includes(status)) continue;
        const courseCode = normalizeCourseCode(historyRow.course_code);
        if (!courseCode) continue;
        if (!historyMap.has(historyRow.student_id)) {
          historyMap.set(historyRow.student_id, new Set());
        }
        historyMap.get(historyRow.student_id).add(courseCode);
      }
    }

    // Fetch allocation rows for this chunk
    const allocations = await PlanAllocation.findAll({
      where: {
        cycle_id: cycleId,
        status: { [Op.ne]: 'REMOVED' },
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

        if (original.locked && res.status !== 'BLOCKED_NEGATIVE') continue;

        let changed = false;
        if (original.status !== res.status) {
          original.status = res.status;
          original.status_reason = res.status_reason;
          changed = true;
        }
        if (original.locked && res.status === 'BLOCKED_NEGATIVE') {
          original.locked = false;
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

        if (res.status === 'BLOCKED_NEGATIVE' && res.alloc_class !== 'CORE') {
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
