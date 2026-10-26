// server/service/planning/allocation/allocationRules.js
'use strict';

const { normalizeAreaName } = require('../normalizers');

const DEFAULT_MANDATORY_ATTRIBUTES = [
  'CORE',
  'CAPSTONE',
  'FOUNDATION CORE',
];

const DEFAULT_ELECTIVE_ATTRIBUTES = [
  'ELECTIVE',
  'LIBERAL EDUCATION',
  'VALUE ADDED COURSES',
  'EXPERIENTIAL LEARNING',
];

/**
 * Normalizes an attribute string for comparison.
 */
function normalizeAttribute(attr) {
  if (!attr) return '';
  return String(attr).trim().toUpperCase();
}

/**
 * Classifies an annexure row into 'CORE' or 'ELECTIVE'.
 * Implements Rule A1.
 *
 * @param {object} annexureRow - { attribute, ... }
 * @param {object} [attributeRules] - { mandatory: string[], elective: string[] }
 * @returns {'CORE'|'ELECTIVE'}
 */
function classify(annexureRow, attributeRules = null) {
  const rawAttr = normalizeAttribute(annexureRow?.attribute);

  let mandatoryList = DEFAULT_MANDATORY_ATTRIBUTES;
  let electiveList = DEFAULT_ELECTIVE_ATTRIBUTES;

  if (attributeRules) {
    if (Array.isArray(attributeRules.mandatory) && attributeRules.mandatory.length > 0) {
      mandatoryList = attributeRules.mandatory.map(normalizeAttribute);
    }
    if (Array.isArray(attributeRules.elective) && attributeRules.elective.length > 0) {
      electiveList = attributeRules.elective.map(normalizeAttribute);
    }
  }

  // Check mandatory list first
  for (const m of mandatoryList) {
    if (rawAttr === m || rawAttr.includes(m)) {
      return 'CORE';
    }
  }

  // Check elective list
  for (const e of electiveList) {
    if (rawAttr === e || rawAttr.includes(e)) {
      return 'ELECTIVE';
    }
  }

  // Default fallback: if it contains "CORE" -> CORE, else ELECTIVE
  if (rawAttr.includes('CORE')) {
    return 'CORE';
  }

  return 'ELECTIVE';
}

/**
 * Determines the source_type for allocating an annexure row to a student.
 * Implements Rule A2 (batch-wide categories) and priority MAJOR > SECONDARY_MAJOR > MINOR > BATCH_WIDE.
 *
 * @param {object} annexureRow - { batch, department, category, ... }
 * @param {object} student - { batch, major, secondary_major, secondaryMajor, minor, discipline_description }
 * @returns {'MAJOR'|'SECONDARY_MAJOR'|'MINOR'|'BATCH_WIDE'|null}
 */
function sourceFor(annexureRow, student) {
  if (!annexureRow || !student) return null;

  const rowBatch = String(annexureRow.batch || '').trim().toUpperCase();
  const stuBatch = String(student.batch || '').trim().toUpperCase();
  if (rowBatch !== stuBatch) {
    return null;
  }

  const category = String(annexureRow.category || '').trim().toUpperCase();
  const isMajorMinorCategory = category === 'MAJOR' || category === 'MINOR';

  // Rule A2: Non-Major/Minor categories (e.g. Foundation Core, Liberal Education) are allocated batch-wide
  if (!isMajorMinorCategory) {
    return 'BATCH_WIDE';
  }

  const rowDepartment = normalizeAreaName(annexureRow.department);
  if (!rowDepartment) {
    return null;
  }

  const describedMajors = extractDisciplineValues(
    student.discipline_description || student.disciplineDescription,
    /^[ \t]*(?:Secondary[ \t]+)?Major[ \t]+in[ \t]*(.+?)[ \t]*$/gim
  );
  const describedMinors = extractDisciplineValues(
    student.discipline_description || student.disciplineDescription,
    /^[ \t]*Minor[ \t]+in[ \t]*(.+?)[ \t]*$/gim
  );
  const stuMajor = normalizeAreaName(
    usableDisciplineValue(student.major) || describedMajors[0]
  );
  const stuSecMajor = normalizeAreaName(
    usableDisciplineValue(student.secondaryMajor || student.secondary_major) || describedMajors[1]
  );
  const stuMinor = normalizeAreaName(
    usableDisciplineValue(student.minor) || describedMinors[0]
  );

  if (category === 'MAJOR' && stuMajor && stuMajor === rowDepartment) {
    return 'MAJOR';
  }

  if (category === 'MAJOR' && stuSecMajor && stuSecMajor === rowDepartment) {
    return 'SECONDARY_MAJOR';
  }

  if (category === 'MINOR' && stuMinor && stuMinor === rowDepartment) {
    return 'MINOR';
  }

  return null;
}

const NON_DECLARATION_VALUES = new Set([
  '',
  'OPEN',
  'UNDECLARED',
  'UNDECLARED MINOR',
  'UNDECLARED MAJOR',
  'N/A',
  '#N/A',
  'NULL',
  'NONE',
  '-',
  'TBD',
]);

function usableDisciplineValue(value) {
  if (value == null) return null;
  const normalized = String(value).trim();
  return NON_DECLARATION_VALUES.has(normalized.toUpperCase()) ? null : normalized;
}

function extractDisciplineValues(description, pattern) {
  if (!description) return [];
  return Array.from(String(description).matchAll(pattern), match => usableDisciplineValue(match[1]));
}

/**
 * Returns initial status for an allocation row.
 * Core rows start as ALLOCATED.
 * Elective rows start as ELIGIBLE.
 *
 * @param {'CORE'|'ELECTIVE'} allocClass
 * @returns {'ALLOCATED'|'ELIGIBLE'}
 */
function decideStatus(allocClass) {
  return allocClass === 'CORE' ? 'ALLOCATED' : 'ELIGIBLE';
}

/**
 * Priority rank for deduplicating sources: MAJOR (1) > SECONDARY_MAJOR (2) > MINOR (3) > BATCH_WIDE (4)
 */
const SOURCE_PRIORITY = {
  MAJOR: 1,
  SECONDARY_MAJOR: 2,
  MINOR: 3,
  BATCH_WIDE: 4,
};

function compareSourcePriority(srcA, srcB) {
  const pA = SOURCE_PRIORITY[srcA] || 99;
  const pB = SOURCE_PRIORITY[srcB] || 99;
  return pA - pB;
}

module.exports = {
  DEFAULT_MANDATORY_ATTRIBUTES,
  DEFAULT_ELECTIVE_ATTRIBUTES,
  classify,
  sourceFor,
  decideStatus,
  SOURCE_PRIORITY,
  compareSourcePriority,
};
