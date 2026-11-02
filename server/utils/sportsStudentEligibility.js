'use strict';

const EXCLUDED_STUDENT_STATUSES = new Set(['LOA', 'STUDY ABROAD']);

function normalizeStudentNumber(value) {
  const text = String(value ?? '').trim();
  if (!/^\d+$/.test(text)) return null;

  try {
    return BigInt(text).toString();
  } catch {
    return null;
  }
}

function studentNumberKey(value) {
  const normalized = normalizeStudentNumber(value);
  return normalized === null ? `invalid:${String(value ?? '').trim()}` : normalized;
}

function normalizeStudentStatus(value) {
  return String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

function getStudentEligibilityDetailsMap(studentNumbers, trackingRows) {
  const statusByStudentNumber = new Map();

  trackingRows.forEach(row => {
    const key = studentNumberKey(row.StudentCvueNo);
    if (!statusByStudentNumber.has(key)) statusByStudentNumber.set(key, new Set());
    statusByStudentNumber.get(key).add(normalizeStudentStatus(row.StudentStatus));
  });

  const detailsByStudent = new Map();
  studentNumbers.forEach(studentNumber => {
    const key = studentNumberKey(studentNumber);
    if (detailsByStudent.has(key)) return;

    const rawStr = String(studentNumber ?? '').trim();
    const normalized = normalizeStudentNumber(studentNumber);
    if (normalized === null) {
      detailsByStudent.set(key, {
        isEligible: false,
        studentNumber: rawStr,
        key,
        code: 'INVALID_STUDENT_NUMBER',
        reason: `Invalid Student Number format: "${rawStr}" (must be numeric)`,
      });
      return;
    }

    const statuses = statusByStudentNumber.get(key);
    if (!statuses) {
      detailsByStudent.set(key, {
        isEligible: false,
        studentNumber: rawStr,
        key,
        code: 'NOT_FOUND_IN_TRACKING',
        reason: 'Student not found in Student Tracking database (StudentData)',
      });
      return;
    }

    const matchedExcluded = [...statuses].find(status => EXCLUDED_STUDENT_STATUSES.has(status));
    if (matchedExcluded) {
      const displayLabel = matchedExcluded === 'LOA' ? 'LOA (Leave of Absence)' : matchedExcluded;
      detailsByStudent.set(key, {
        isEligible: false,
        studentNumber: rawStr,
        key,
        code: 'EXCLUDED_STATUS',
        reason: `Excluded student status: ${displayLabel}`,
        status: matchedExcluded,
      });
      return;
    }

    detailsByStudent.set(key, {
      isEligible: true,
      studentNumber: rawStr,
      key,
      code: 'ELIGIBLE',
      reason: 'Eligible',
      status: [...statuses][0] || 'ACTIVE',
    });
  });

  return detailsByStudent;
}

function getDisqualifiedStudentKeys(studentNumbers, trackingRows) {
  const detailsMap = getStudentEligibilityDetailsMap(studentNumbers, trackingRows);
  const disqualified = new Set();
  for (const [key, details] of detailsMap.entries()) {
    if (!details.isEligible) {
      disqualified.add(key);
    }
  }
  return disqualified;
}

module.exports = {
  EXCLUDED_STUDENT_STATUSES,
  getDisqualifiedStudentKeys,
  getStudentEligibilityDetailsMap,
  normalizeStudentNumber,
  normalizeStudentStatus,
  studentNumberKey,
};
