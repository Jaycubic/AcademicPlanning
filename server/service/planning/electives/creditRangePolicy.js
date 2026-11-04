'use strict';

const DEFAULT_CREDIT_RANGE = Object.freeze({
  minimum_credits: 18,
  maximum_credits: 21,
});

function normalizeScopeValue(value) {
  return String(value || '').trim().replace(/\s+/g, ' ').toUpperCase();
}

function normalizeStudentId(value) {
  return String(value || '').trim().toUpperCase();
}

function normalizeBatchScope(value) {
  return String(value || '').replace(/\s+/g, '').toUpperCase();
}

function normalizeDeclaredArea(value) {
  const normalized = normalizeScopeValue(value);
  if (['', 'UNDECLARED', 'UNDECLARED MINOR', 'UNDECLARED MAJOR', 'OPEN', 'N/A', 'NONE', 'NULL', '-'].includes(normalized)) {
    return '';
  }
  return normalized;
}

function normalizeRange(range, fallback = DEFAULT_CREDIT_RANGE) {
  const minimum = Number(range?.minimum_credits);
  const maximum = Number(range?.maximum_credits);
  if (
    Number.isFinite(minimum)
    && Number.isFinite(maximum)
    && minimum >= 0
    && maximum >= minimum
    && maximum <= 999
  ) {
    return { minimum_credits: minimum, maximum_credits: maximum };
  }
  return { ...fallback };
}

function normalizeCreditRangePolicies(value) {
  const policies = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const batches = policies.batches && typeof policies.batches === 'object' && !Array.isArray(policies.batches)
    ? policies.batches
    : {};
  const students = policies.students && typeof policies.students === 'object' && !Array.isArray(policies.students)
    ? policies.students
    : {};
  const majorMinor = Array.isArray(policies.major_minor) ? policies.major_minor : [];

  return {
    default: normalizeRange(policies.default),
    batches: Object.fromEntries(
      Object.entries(batches).map(([key, range]) => [String(key).trim(), normalizeRange(range)])
    ),
    major_minor: majorMinor
      .filter(rule => rule && typeof rule.major === 'string' && typeof rule.minor === 'string')
      .map(rule => ({
        major: rule.major.trim(),
        minor: rule.minor.trim(),
        ...normalizeRange(rule),
      })),
    students: Object.fromEntries(
      Object.entries(students).map(([key, range]) => [String(key).trim(), normalizeRange(range)])
    ),
  };
}

function validateCreditRangePolicies(value, allowedBatches = null) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError('Credit range settings must be an object.');
  }

  const validateRange = (range, label) => {
    const minimum = Number(range?.minimum_credits);
    const maximum = Number(range?.maximum_credits);
    if (
      !Number.isFinite(minimum)
      || !Number.isFinite(maximum)
      || minimum < 0
      || maximum < minimum
      || maximum > 999
    ) {
      throw new TypeError(`${label} must have valid minimum and maximum credits (0–999), with minimum no greater than maximum.`);
    }
  };

  if (value.default) validateRange(value.default, 'Default range');

  const batches = value.batches || {};
  if (!batches || typeof batches !== 'object' || Array.isArray(batches)) {
    throw new TypeError('Batch credit ranges must be an object.');
  }
  const allowedBatchKeys = Array.isArray(allowedBatches)
    ? new Set(allowedBatches.map(normalizeScopeValue))
    : null;
  for (const [batch, range] of Object.entries(batches)) {
    if (allowedBatchKeys && !allowedBatchKeys.has(normalizeScopeValue(batch))) {
      throw new TypeError(`Batch "${batch}" is outside this planning cycle.`);
    }
    validateRange(range, `Batch "${batch}" range`);
  }

  if (!Array.isArray(value.major_minor || [])) {
    throw new TypeError('Major + Minor credit ranges must be an array.');
  }
  const seenPairs = new Set();
  for (const rule of value.major_minor || []) {
    if (!rule || !String(rule.major || '').trim() || !String(rule.minor || '').trim()) {
      throw new TypeError('Interdisciplinary ranges require both a Major and a Minor.');
    }
    const pair = `${normalizeScopeValue(rule.major)}\u0000${normalizeScopeValue(rule.minor)}`;
    if (seenPairs.has(pair)) throw new TypeError('Duplicate Major + Minor credit range.');
    seenPairs.add(pair);
    validateRange(rule, `Major "${rule.major}" + Minor "${rule.minor}" range`);
  }

  const students = value.students || {};
  if (!students || typeof students !== 'object' || Array.isArray(students)) {
    throw new TypeError('Student credit ranges must be an object.');
  }
  for (const [studentId, range] of Object.entries(students)) {
    if (!normalizeStudentId(studentId)) throw new TypeError('Student credit ranges require a Student ID.');
    validateRange(range, `Student "${studentId}" range`);
  }

  return normalizeCreditRangePolicies(value);
}

function resolveCreditRange(policies, { batch, major, minor, studentId }) {
  const normalized = normalizeCreditRangePolicies(policies);
  const studentKey = normalizeStudentId(studentId);
  const studentRule = Object.entries(normalized.students)
    .find(([key]) => normalizeStudentId(key) === studentKey)?.[1];
  if (studentRule) return { ...studentRule, scope: 'STUDENT' };

  const majorKey = normalizeDeclaredArea(major);
  const minorKey = normalizeDeclaredArea(minor);
  if (majorKey && minorKey) {
    const areaRule = normalized.major_minor.find(rule =>
      normalizeDeclaredArea(rule.major) === majorKey
      && normalizeDeclaredArea(rule.minor) === minorKey
    );
    if (areaRule) return { ...areaRule, scope: 'MAJOR_MINOR' };
  }

  const batchKey = normalizeBatchScope(batch);
  const batchRule = Object.entries(normalized.batches)
    .find(([key]) => normalizeBatchScope(key) === batchKey)?.[1];
  if (batchRule) return { ...batchRule, scope: 'BATCH' };

  return { ...normalized.default, scope: 'DEFAULT' };
}

module.exports = {
  DEFAULT_CREDIT_RANGE,
  normalizeScopeValue,
  normalizeDeclaredArea,
  normalizeCreditRangePolicies,
  validateCreditRangePolicies,
  resolveCreditRange,
};
