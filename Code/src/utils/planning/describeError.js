// src/utils/planning/describeError.js
/**
 * Maps PlanningApiError codes to user-friendly { title, description, status }.
 * Table-driven for easy extension.
 */

const ERROR_MAP = {
  // Network / generic
  NETWORK:          { title: 'Connection error', description: 'Could not reach the server. Check your network and try again.', status: 'error' },
  UNKNOWN:          { title: 'Unexpected error', description: 'An unexpected error occurred. Please try again.', status: 'error' },

  // Cycle lifecycle
  CYCLE_EXISTS:     { title: 'Cycle already exists', description: 'A planning cycle for this academic year already exists.', status: 'warning' },
  CYCLE_LOCKED:     { title: 'Cycle is locked', description: 'This planning cycle is locked and cannot be modified.', status: 'warning' },
  INVALID_TRANSITION: { title: 'Invalid transition', description: 'This status change is not allowed at this stage.', status: 'warning' },

  // Sectioning engine
  ENGINE_DOWN:      { title: 'Sectioning engine unavailable', description: 'The Rust sectioning service is not responding. Try again in a few minutes.', status: 'error' },
  PREVIEW_STALE:    { title: 'Preview is out of date', description: 'Re-run the preview before applying.', status: 'warning' },

  // Validation
  SUBMIT_BLOCKED:   { title: 'Cannot submit yet', description: 'There are errors that must be fixed before submitting.', status: 'error' },
  RULE_REGEX_INVALID: { title: 'Invalid regex', description: 'One or more regex patterns are invalid. Fix them and try again.', status: 'error' },

  // Section / offering operations
  STALE:            { title: 'Row was updated', description: 'Another user has changed this row. The page will refresh.', status: 'warning' },
  MERGE_FACULTY_CONFLICT: { title: 'Faculty conflict', description: 'The sections to merge have different faculty assigned.', status: 'warning' },
  UNDER_CAPACITY:   { title: 'Under capacity', description: 'Enrolled students exceed the section capacity.', status: 'warning' },

  // Auth / scope
  FORBIDDEN:        { title: 'Access denied', description: 'You do not have permission to perform this action.', status: 'error' },
  NOT_FOUND:        { title: 'Not found', description: 'The requested resource could not be found.', status: 'error' },

  // Preflight
  LEDGER_EMPTY:     { title: 'No course allocation data', description: 'The Course Allocation ledger for this cycle is empty.', status: 'error' },
  LEDGER_NO_SOURCE_TYPE: { title: 'Missing source type', description: 'Some ledger rows are missing a source type.', status: 'error' },
  NO_ANNEXURE_RULES: { title: 'No annexure rules', description: 'No annexure rules are configured for this cycle.', status: 'error' },
};

/**
 * @param {Error|{code?: string, message?: string}} err
 * @returns {{ title: string, description: string, status: 'error'|'warning' }}
 */
export function describeError(err) {
  const code = err?.code ?? 'UNKNOWN';
  const httpStatus = err?.status ?? 0;

  // HTTP-status fallbacks
  if (!ERROR_MAP[code]) {
    if (httpStatus === 403) return ERROR_MAP['FORBIDDEN'];
    if (httpStatus === 404) return ERROR_MAP['NOT_FOUND'];
    if (httpStatus === 409) return { title: 'Conflict', description: err?.message ?? 'A conflict occurred.', status: 'warning' };
    if (httpStatus === 422) return { title: 'Validation error', description: err?.message ?? 'The request is invalid.', status: 'error' };
  }

  const mapped = ERROR_MAP[code];
  if (mapped) return mapped;

  return {
    title: 'Error',
    description: err?.message ?? 'An unexpected error occurred.',
    status: 'error',
  };
}
