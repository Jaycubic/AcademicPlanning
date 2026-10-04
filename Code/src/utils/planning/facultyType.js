// src/utils/planning/facultyType.js
/**
 * Faculty type utilities and colour mapping.
 */

export const FACULTY_TYPES = ['Regular', 'Visiting', 'Adjunct', 'Academic Specialist'];

/** Maps raw API strings to canonical display type */
const TYPE_ALIASES = {
  regular: 'Regular',
  visiting: 'Visiting',
  adjunct: 'Adjunct',
  'academic specialist': 'Academic Specialist',
  academicspecialist: 'Academic Specialist',
};

/**
 * Normalises a raw employment_type string to a canonical FACULTY_TYPES value.
 * Returns null for unknown types.
 * @param {string} raw
 * @returns {string|null}
 */
export function normalizeType(raw) {
  if (!raw) return null;
  const key = String(raw).trim().toLowerCase().replace(/\s+/g, ' ');
  return TYPE_ALIASES[key] ?? null;
}

/**
 * Chakra colorScheme per faculty type (used in FacultyTypeChip).
 * Keys match canonical FACULTY_TYPES values.
 */
export const FACULTY_TYPE_COLORS = {
  Regular: 'blue',
  Visiting: 'orange',
  Adjunct: 'purple',
  'Academic Specialist': 'teal',
};
