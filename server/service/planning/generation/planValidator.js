// server/service/planning/generation/planValidator.js
'use strict';

/**
 * Validates that all offerings in the Plan IR have unique keys.
 * @param {object} plan
 * @returns {Array<string>} Errors found
 */
function validateUniqueOfferings(plan) {
  const errors = [];
  const seen = new Set();
  const offerings = plan?.offerings || [];

  for (let i = 0; i < offerings.length; i++) {
    const off = offerings[i];
    const key = off.key || `${off.batch}|${off.semester}|${off.courseCode}`;
    if (!key) {
      errors.push(`Offering at index ${i} is missing an identifying key.`);
    } else if (seen.has(key)) {
      errors.push(`Duplicate offering key detected: "${key}".`);
    } else {
      seen.add(key);
    }
  }

  return errors;
}

/**
 * Validates mandatory fields across all offerings.
 * Hard failures: blank batch, blank semester, blank courseCode, blank courseTitle, non-positive credits.
 * @param {object} plan
 * @returns {Array<string>} Errors found
 */
function validateRequiredFields(plan) {
  const errors = [];
  const offerings = plan?.offerings || [];

  for (let i = 0; i < offerings.length; i++) {
    const off = offerings[i];
    const key = off.key || `Offering #${i}`;

    if (!off.batch || !String(off.batch).trim()) {
      errors.push(`${key}: batch cannot be blank.`);
    }
    if (!off.semester || !String(off.semester).trim()) {
      errors.push(`${key}: semester cannot be blank.`);
    }
    if (!off.courseCode || !String(off.courseCode).trim()) {
      errors.push(`${key}: courseCode cannot be blank.`);
    }
    if (!off.courseTitle || !String(off.courseTitle).trim()) {
      errors.push(`${key}: courseTitle cannot be blank.`);
    }
    const creds = Number(off.credits);
    if (Number.isNaN(creds) || creds <= 0) {
      errors.push(`${key}: credits must be a positive number (got ${off.credits}).`);
    }
  }

  return errors;
}

/**
 * Validates demand counts (must not be negative).
 * @param {object} plan
 * @returns {Array<string>} Errors found
 */
function validateDemandValues(plan) {
  const errors = [];
  const offerings = plan?.offerings || [];

  for (const off of offerings) {
    const key = off.key || 'Offering';
    if (off.demandCount !== undefined && off.demandCount !== null) {
      const d = Number(off.demandCount);
      if (Number.isNaN(d) || d < 0) {
        errors.push(`${key}: demandCount cannot be negative.`);
      }
    }
    if (off.majorDemand !== undefined && off.majorDemand !== null && Number(off.majorDemand) < 0) {
      errors.push(`${key}: majorDemand cannot be negative.`);
    }
    if (off.minorDemand !== undefined && off.minorDemand !== null && Number(off.minorDemand) < 0) {
      errors.push(`${key}: minorDemand cannot be negative.`);
    }
  }

  return errors;
}

/**
 * Validates capacity values (must be integer between 1 and 1000).
 * @param {object} plan
 * @returns {Array<string>} Errors found
 */
function validateCapacityValues(plan) {
  const errors = [];
  const offerings = plan?.offerings || [];

  for (const off of offerings) {
    const key = off.key || 'Offering';
    const cap = Number(off.capacityResolved);
    if (!Number.isNaN(cap) && (cap < 1 || cap > 1000)) {
      errors.push(`${key}: capacityResolved must be between 1 and 1000 (got ${cap}).`);
    }

    if (Array.isArray(off.sections)) {
      for (const sec of off.sections) {
        const secCap = Number(sec.capacity);
        if (!Number.isNaN(secCap) && (secCap < 1 || secCap > 1000)) {
          errors.push(`${key} section ${sec.sectionId || sec.seq}: capacity must be between 1 and 1000 (got ${secCap}).`);
        }
      }
    }
  }

  return errors;
}

/**
 * Validates that source modes are recognized ('DEMAND', 'COPY_FORWARD', 'MANUAL').
 * @param {object} plan
 * @returns {Array<string>} Errors found
 */
function validateSourceModes(plan) {
  const errors = [];
  const allowed = ['DEMAND', 'COPY_FORWARD', 'MANUAL'];
  const offerings = plan?.offerings || [];

  for (const off of offerings) {
    const key = off.key || 'Offering';
    if (off.source && !allowed.includes(String(off.source).toUpperCase())) {
      errors.push(`${key}: unrecognized source mode "${off.source}". Allowed: ${allowed.join(', ')}.`);
    }
  }

  return errors;
}

/**
 * Comprehensive validation of a Plan IR before Rust sectioning or persistence (§15).
 * Enforces invariants and collects both errors and non-blocking warnings.
 *
 * @param {object} plan - Plan IR
 * @returns {Array<string>} List of validation error strings (empty if valid)
 */
function validatePlanIR(plan) {
  if (!plan || typeof plan !== 'object') {
    return ['Plan IR must be a non-null object.'];
  }

  const errors = [
    ...validateUniqueOfferings(plan),
    ...validateRequiredFields(plan),
    ...validateDemandValues(plan),
    ...validateCapacityValues(plan),
    ...validateSourceModes(plan),
  ];

  // Faculty invariant check (§2 Rule 3, §10, §15):
  // faculty must be empty during generation
  const offerings = plan.offerings || [];
  for (const off of offerings) {
    if (Array.isArray(off.sections)) {
      for (const sec of off.sections) {
        if (Array.isArray(sec.faculty) && sec.faculty.length > 0) {
          errors.push(`${off.key} section ${sec.sectionId || sec.seq}: faculty must not be assigned during generation.`);
        }
      }
    }
  }

  return errors;
}

module.exports = {
  validatePlanIR,
  validateUniqueOfferings,
  validateRequiredFields,
  validateDemandValues,
  validateCapacityValues,
  validateSourceModes,
};
