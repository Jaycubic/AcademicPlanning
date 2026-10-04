// src/utils/planning/editPermissions.js
/**
 * UI mirror of the P5 permission matrix.
 * Used ONLY to pre-disable controls and show tooltips.
 * The server remains authoritative — never gate on this alone.
 */

/**
 * @param {{ scope, cycle, submission, departmentId }} params
 * @returns {{ allowed: boolean, reason: string|null }}
 */
export function canEditFaculty({ scope, cycle, submission, departmentId }) {
  if (!cycle || !scope) return { allowed: false, reason: 'Cycle is not open for faculty entry' };

  if (cycle.status === 'LOCKED' || cycle.is_baseline) {
    return { allowed: false, reason: 'Baseline plans are read-only' };
  }

  if (cycle.status !== 'FACULTY_ENTRY' && cycle.status !== 'UNDER_REVIEW') {
    return { allowed: false, reason: 'Cycle is not open for faculty entry' };
  }

  if (!scope.is_admin) {
    const myDepts = scope.departments?.map((d) => d.id) ?? [];
    if (!myDepts.includes(departmentId)) {
      return { allowed: false, reason: 'You are not the HOD of this department' };
    }
  }

  const status = submission?.status;
  if (status === 'SUBMITTED') {
    return { allowed: false, reason: 'Department plan was submitted — waiting for Dean review' };
  }
  if (status === 'APPROVED') {
    return { allowed: false, reason: 'Department plan is approved' };
  }

  return { allowed: true, reason: null };
}

/**
 * @param {{ scope, cycle, submission, departmentId }} params
 * @returns {{ allowed: boolean, reason: string|null }}
 */
export function canSubmit({ scope, cycle, submission, departmentId }) {
  const edit = canEditFaculty({ scope, cycle, submission, departmentId });
  if (!edit.allowed) return edit;

  if (submission?.status === 'SUBMITTED') {
    return { allowed: false, reason: 'Already submitted' };
  }

  return { allowed: true, reason: null };
}

/**
 * @param {{ scope, cycle }} params
 * @returns {{ allowed: boolean, reason: string|null }}
 */
export function canReview({ scope, cycle }) {
  if (!scope?.can?.review && !scope?.is_admin) {
    return { allowed: false, reason: 'Dean review is available to school Deans and administrators.' };
  }
  if (cycle?.status !== 'UNDER_REVIEW' && cycle?.status !== 'FACULTY_ENTRY') {
    return { allowed: false, reason: 'Cycle is not in review phase.' };
  }
  return { allowed: true, reason: null };
}
