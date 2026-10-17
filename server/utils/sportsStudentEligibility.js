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

function getDisqualifiedStudentKeys(studentNumbers, trackingRows) {
  const statusByStudentNumber = new Map();

  trackingRows.forEach(row => {
    const key = studentNumberKey(row.StudentCvueNo);
    if (!statusByStudentNumber.has(key)) statusByStudentNumber.set(key, new Set());
    statusByStudentNumber.get(key).add(normalizeStudentStatus(row.StudentStatus));
  });

  const disqualified = new Set();
  studentNumbers.forEach(studentNumber => {
    const key = studentNumberKey(studentNumber);
    const statuses = statusByStudentNumber.get(key);
    if (!statuses || [...statuses].some(status => EXCLUDED_STUDENT_STATUSES.has(status))) {
      disqualified.add(key);
    }
  });

  return disqualified;
}

module.exports = {
  getDisqualifiedStudentKeys,
  normalizeStudentNumber,
  studentNumberKey,
};
