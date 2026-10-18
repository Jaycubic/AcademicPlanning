'use strict';

const { normalizeCourseCode } = require('../crosslist/ruleParser');

function findConflictingCourses(student, courseCode, currentCourseCodes, historyCourseCodes, conflictIndex) {
  const candidateCode = normalizeCourseCode(courseCode);
  if (!candidateCode) return [];

  const opposingCodes = conflictIndex.buildStudentConflictMap(student).get(candidateCode);
  if (!opposingCodes) return [];

  const existingCodes = new Set(
    [...Array.from(currentCourseCodes || []), ...Array.from(historyCourseCodes || [])]
      .map(normalizeCourseCode)
      .filter(Boolean)
  );
  return Array.from(opposingCodes).filter(code => existingCodes.has(code));
}

/**
 * Resolves negative cross-listing conflicts and degree-audit history for one student.
 * Hard negative rules and audit history override locks; for a core/core conflict,
 * an existing locked allocation wins, otherwise the lexically earlier code wins.
 */
function resolveStudentConflicts(student, allocationRows = [], historyCourseCodes = new Set(), conflictIndex) {
  if (!allocationRows || allocationRows.length === 0) return [];

  const conflictMap = conflictIndex.buildStudentConflictMap(student);
  const historySet = new Set(
    Array.from(historyCourseCodes || []).map(normalizeCourseCode).filter(Boolean)
  );
  const rows = allocationRows.map(row => ({
    ...row,
    course_code: normalizeCourseCode(row.course_code),
    conflict_with: Array.isArray(row.conflict_with) ? [...row.conflict_with] : [],
    status_reason: row.status_reason || null,
  }));
  const historyBlockedRows = new Set();
  const negativeBlockedRows = new Set();

  const addConflictWith = (row, otherCode) => {
    if (!row.conflict_with.includes(otherCode)) {
      row.conflict_with.push(otherCode);
    }
  };
  const blockRow = (row, reason, conflictingCode) => {
    row.status = 'BLOCKED_NEGATIVE';
    row.status_reason = reason;
    row.locked = false;
    row.conflict_ack = false;
    negativeBlockedRows.add(row);
    addConflictWith(row, conflictingCode);
  };

  for (const row of rows) {
    const opposingCodes = conflictMap.get(row.course_code);
    if (!opposingCodes) continue;

    for (const historyCode of historySet) {
      if (opposingCodes.has(historyCode)) {
        blockRow(row, `Blocked by previously enrolled or completed course ${historyCode}`, historyCode);
        historyBlockedRows.add(row);
      }
    }
  }

  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      const rowA = rows[i];
      const rowB = rows[j];
      const opposingCodes = conflictMap.get(rowA.course_code);
      if (!opposingCodes || !opposingCodes.has(rowB.course_code)) continue;

      const codeA = rowA.course_code;
      const codeB = rowB.course_code;

      if (rowA.alloc_class === 'CORE' && rowB.alloc_class === 'CORE') {
        const rowAIsLockedActive = rowA.locked && ['ALLOCATED', 'FORCED'].includes(rowA.status);
        const rowBIsLockedActive = rowB.locked && ['ALLOCATED', 'FORCED'].includes(rowB.status);
        const [winner, loser] = rowAIsLockedActive !== rowBIsLockedActive
          ? (rowAIsLockedActive ? [rowA, rowB] : [rowB, rowA])
          : (codeA.localeCompare(codeB) <= 0 ? [rowA, rowB] : [rowB, rowA]);

        if (!historyBlockedRows.has(winner) && !negativeBlockedRows.has(winner)) {
          if (!winner.locked) winner.status = 'ALLOCATED';
          addConflictWith(winner, loser.course_code);
          if (winner.conflict_ack === undefined) winner.conflict_ack = false;
        }
        blockRow(loser, `Blocked by conflicting course ${winner.course_code}`, winner.course_code);
      } else if (rowA.alloc_class === 'CORE' && rowB.alloc_class === 'ELECTIVE') {
        if (!historyBlockedRows.has(rowA)) {
          if (!rowA.locked) rowA.status = 'ALLOCATED';
          addConflictWith(rowA, codeB);
        }
        blockRow(rowB, `Blocked by core course ${codeA}`, codeA);
      } else if (rowA.alloc_class === 'ELECTIVE' && rowB.alloc_class === 'CORE') {
        blockRow(rowA, `Blocked by core course ${codeB}`, codeB);
        if (!historyBlockedRows.has(rowB)) {
          if (!rowB.locked) rowB.status = 'ALLOCATED';
          addConflictWith(rowB, codeA);
        }
      } else {
        const rowAIsActive = ['ALLOCATED', 'SELECTED', 'FORCED'].includes(rowA.status);
        const rowBIsActive = ['ALLOCATED', 'SELECTED', 'FORCED'].includes(rowB.status);
        if (rowAIsActive && rowBIsActive) {
          const rowAIsLockedActive = rowA.locked;
          const rowBIsLockedActive = rowB.locked;
          const [winner, loser] = rowAIsLockedActive !== rowBIsLockedActive
            ? (rowAIsLockedActive ? [rowA, rowB] : [rowB, rowA])
            : (codeA.localeCompare(codeB) <= 0 ? [rowA, rowB] : [rowB, rowA]);
          addConflictWith(winner, loser.course_code);
          blockRow(loser, `Blocked by conflicting course ${winner.course_code}`, winner.course_code);
        } else if (rowAIsActive) {
          addConflictWith(rowA, codeB);
          blockRow(rowB, `Blocked by selected course ${codeA}`, codeA);
        } else if (rowBIsActive) {
          blockRow(rowA, `Blocked by selected course ${codeB}`, codeB);
          addConflictWith(rowB, codeA);
        } else {
          if (rowA.status !== 'BLOCKED_NEGATIVE') rowA.status = 'ELIGIBLE';
          if (rowB.status !== 'BLOCKED_NEGATIVE') rowB.status = 'ELIGIBLE';
          addConflictWith(rowA, codeB);
          addConflictWith(rowB, codeA);
        }
      }
    }
  }

  return rows;
}

module.exports = { findConflictingCourses, resolveStudentConflicts };
