// src/utils/planning/describeError.js
/**
 * Maps PlanningApiError codes to user-friendly { title, description, status }.
 * Table-driven for easy extension.
 */

const ERROR_MAP = {
  // Network / generic
  NETWORK:          { title: 'Connection error', description: 'Could not reach the server. Check your network and try again.', status: 'error' },
  UNKNOWN:          { title: 'Unexpected error', description: 'An unexpected error occurred. Please try again.', status: 'error' },
  ROUTE_NOT_FOUND:  { title: 'Endpoint not found', description: 'The server has no matching endpoint for this action. This is a bug — please report it.', status: 'error' },

  // Cycle lifecycle
  CYCLE_EXISTS:     { title: 'Cycle already exists', description: 'A planning cycle for this academic year already exists.', status: 'warning' },
  CYCLE_LOCKED:     { title: 'Cycle is locked', description: 'This planning cycle is locked and cannot be modified.', status: 'warning' },
  INVALID_TRANSITION: { title: 'Invalid transition', description: 'This status change is not allowed at this stage.', status: 'warning' },
  GUARD_FAILED:     { title: 'Transition blocked', description: 'Validation rules or requirements must be satisfied before this transition.', status: 'error' },

  // Pipeline / Engine
  PIPELINE_RUNNING: { title: 'Pipeline in progress', description: 'A planning job is already running for this cycle. Please wait for it to finish.', status: 'warning' },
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

  // Preflight & Ledger
  NO_LEDGER:        { title: 'No course allocation data', description: 'No course allocation ledger data was found for this academic year.', status: 'error' },
  PREFLIGHT_FAILED: { title: 'Data preflight check failed', description: 'Issues were found during preflight validation that need resolution.', status: 'error' },
  LEDGER_EMPTY:     { title: 'No course allocation data', description: 'The Course Allocation ledger for this cycle is empty.', status: 'error' },
  LEDGER_NO_SOURCE_TYPE: { title: 'Missing source type', description: 'Some ledger rows are missing a source type.', status: 'error' },
  NO_ANNEXURE_RULES: { title: 'No annexure rules', description: 'No annexure rules are configured for this cycle.', status: 'error' },
};

/**
 * @param {Error|{code?: string, message?: string, status?: number}} err
 * @returns {{ title: string, description: string, status: 'error'|'warning' }}
 */
export function describeError(err) {
  const code = err?.code ?? 'UNKNOWN';
  const httpStatus = err?.status ?? 0;
  const rawMessage = err?.message;

  // Exact code match
  if (ERROR_MAP[code]) {
    const item = ERROR_MAP[code];
    return {
      title: item.title,
      description: (code === 'ROUTE_NOT_FOUND' && rawMessage) ? rawMessage : item.description,
      status: item.status,
    };
  }

  // HTTP-status fallbacks
  if (httpStatus === 403) return ERROR_MAP['FORBIDDEN'];
  if (httpStatus === 404) return ERROR_MAP['NOT_FOUND'];
  if (httpStatus === 409) return { title: 'Conflict', description: rawMessage || 'A conflict occurred.', status: 'warning' };
  if (httpStatus === 422) return { title: 'Validation error', description: rawMessage || 'The request is invalid.', status: 'error' };

  const statusSuffix = httpStatus ? ` (HTTP ${httpStatus})` : '';
  const messageText = (rawMessage && !rawMessage.startsWith('Request failed with status code'))
    ? rawMessage
    : (code !== 'UNKNOWN' ? `Error code: ${code}` : 'An unexpected error occurred. Please try again.');

  return {
    title: code !== 'UNKNOWN' ? `Error: ${code}` : 'Error',
    description: `${messageText}${statusSuffix}`,
    status: 'error',
  };
}
