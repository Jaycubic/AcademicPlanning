// server/service/planning/permissionGate.js
'use strict';

const CYCLE_STEPS = ['DRAFT', 'DEMAND_READY', 'SECTIONED', 'FACULTY_ENTRY', 'UNDER_REVIEW', 'LOCKED'];

/**
 * Creates an Error with http and code properties.
 * @param {string} message
 * @param {number} http
 * @param {string} code
 * @returns {Error}
 */
function createGateError(message, http, code) {
  const err = new Error(message);
  err.http = http;
  err.code = code;
  return err;
}

/**
 * Validates permissions for a requested planning action.
 * Synchronous execution using req.planningScope (and fallback to req.user).
 *
 * @param {object} req - Express request with req.user and req.planningScope
 * @param {object} context
 * @param {string} context.action - GRID_READ, REPORT_READ, FEEDBACK_READ, FACULTY_EDIT, REMARK_EDIT, SUBMIT, RETURN, APPROVE, STRUCT_EDIT, OFFERING_EDIT
 * @param {object} [context.cycle] - PlanCycle instance or plain object
 * @param {number} [context.departmentId] - offering department ID
 * @param {object} [context.submission] - PlanSubmission instance or plain object
 * @throws {{ http: number, code: string, message: string }}
 */
function assert(req, { action, cycle, departmentId, submission } = {}) {
  const scope = req?.planningScope;
  const user = req?.user;
  const isAdmin = (scope && scope.is_admin) || (user && user.role === 'admin');

  // Baseline cycle check: baseline cycles are strictly read-only
  if (cycle?.is_baseline) {
    if (!['GRID_READ', 'REPORT_READ', 'WORKFLOW_READ', 'COURSE_REVIEW_READ'].includes(action)) {
      throw createGateError('Baseline cycles are read-only.', 409, 'CYCLE_LOCKED');
    }
  }

  const cycleStatus = cycle?.status;
  const cycleIdx = cycleStatus ? CYCLE_STEPS.indexOf(cycleStatus) : -1;
  const sectionedIdx = CYCLE_STEPS.indexOf('SECTIONED');
  const facultyEntryIdx = CYCLE_STEPS.indexOf('FACULTY_ENTRY');
  const subStatus = submission?.status;

  const targetDeptId = departmentId !== undefined && departmentId !== null ? Number(departmentId) : null;
  const isDeanForDept = targetDeptId !== null && !!scope?.departments?.some(d => d.id === targetDeptId && d.is_dean);
  const isHodForDept = targetDeptId !== null && !!scope?.departments?.some(d => d.id === targetDeptId && d.is_hod);

  const hasAnyDean = !!(scope?.schools?.length > 0 || scope?.departments?.some(d => d.is_dean));
  const hasAnyHod = !!scope?.departments?.some(d => d.is_hod);
  const isPlanner = isAdmin || hasAnyDean || hasAnyHod;

  switch (action) {
    case 'GRID_READ':
    case 'REPORT_READ': {
      if (isAdmin) return;

      if (!isPlanner) {
        throw createGateError('Access denied. Planning privileges required.', 403, 'FORBIDDEN');
      }

      if (targetDeptId !== null && !isDeanForDept && !isHodForDept) {
        throw createGateError(`Access denied for department ${targetDeptId}.`, 403, 'FORBIDDEN');
      }

      if (cycle && cycleIdx !== -1 && cycleIdx < sectionedIdx) {
        throw createGateError(
          `Grid and report access is available once cycle reaches SECTIONED (current: ${cycleStatus}).`,
          409,
          'CYCLE_STATE'
        );
      }
      return;
    }

    case 'COURSE_REVIEW_READ': {
      if (isAdmin) return;

      if (!isPlanner) {
        throw createGateError('Access denied. Planning privileges required.', 403, 'FORBIDDEN');
      }

      if (targetDeptId !== null && !isDeanForDept && !isHodForDept) {
        throw createGateError(`Access denied for department ${targetDeptId}.`, 403, 'FORBIDDEN');
      }
      return;
    }

    case 'WORKFLOW_READ': {
      if (!isPlanner) {
        throw createGateError('Access denied. Planning privileges required.', 403, 'FORBIDDEN');
      }
      return;
    }

    case 'FEEDBACK_READ': {
      if (!isPlanner) {
        throw createGateError('Access denied. Faculty feedback is restricted to academic planners.', 403, 'FORBIDDEN');
      }
      return;
    }

    case 'STRUCT_EDIT':
    case 'OFFERING_EDIT': {
      if (!isAdmin) {
        throw createGateError('Access denied. Administrator privileges required for structural edits.', 403, 'FORBIDDEN');
      }
      if (cycleStatus === 'LOCKED') {
        throw createGateError('Cycle is locked. No edits are allowed.', 409, 'CYCLE_LOCKED');
      }
      if (cycleStatus === 'DRAFT') {
        throw createGateError('Structural edits cannot be performed while cycle is in DRAFT state.', 409, 'CYCLE_STATE');
      }
      return;
    }

    case 'FACULTY_EDIT':
    case 'REMARK_EDIT': {
      if (cycleStatus === 'LOCKED') {
        throw createGateError('Cycle is locked. No edits are allowed.', 409, 'CYCLE_LOCKED');
      }

      if (isAdmin) return;

      if (targetDeptId === null) {
        throw createGateError('Offerings without assigned department are admin-only.', 403, 'FORBIDDEN');
      }

      if (!isDeanForDept && !isHodForDept) {
        throw createGateError(`Access denied for department ${targetDeptId}.`, 403, 'FORBIDDEN');
      }

      // Check permissions: if user is both Dean and HOD, apply most permissive rule
      if (isDeanForDept && isHodForDept) {
        const deanAllowedCycle = ['FACULTY_ENTRY', 'UNDER_REVIEW'].includes(cycleStatus);
        const deanAllowedSub = subStatus !== 'APPROVED';
        if (deanAllowedCycle && deanAllowedSub) return;

        const hodAllowedCycle = cycleStatus === 'FACULTY_ENTRY';
        const hodAllowedSub = ['OPEN', 'RETURNED'].includes(subStatus);
        if (hodAllowedCycle && hodAllowedSub) return;

        // Neither combination is satisfied -> determine error code
        if (!deanAllowedCycle && !hodAllowedCycle) {
          throw createGateError(`Edits not permitted in cycle state "${cycleStatus}".`, 409, 'CYCLE_STATE');
        }
        throw createGateError(`Edits not permitted for submission state "${subStatus}".`, 409, 'SUBMISSION_STATE');
      }

      if (isDeanForDept) {
        if (!['FACULTY_ENTRY', 'UNDER_REVIEW'].includes(cycleStatus)) {
          throw createGateError(
            `Dean edits are only permitted in FACULTY_ENTRY or UNDER_REVIEW (current: ${cycleStatus}).`,
            409,
            'CYCLE_STATE'
          );
        }
        if (subStatus === 'APPROVED') {
          throw createGateError('Cannot edit faculty assignments for an approved submission.', 409, 'SUBMISSION_STATE');
        }
        return;
      }

      if (isHodForDept) {
        if (cycleStatus !== 'FACULTY_ENTRY') {
          throw createGateError(
            `HOD edits are only permitted in FACULTY_ENTRY cycle state (current: ${cycleStatus}).`,
            409,
            'CYCLE_STATE'
          );
        }
        if (subStatus && !['OPEN', 'RETURNED'].includes(subStatus)) {
          throw createGateError(
            `HOD edits are only permitted when submission is OPEN or RETURNED (current: ${subStatus}).`,
            409,
            'SUBMISSION_STATE'
          );
        }
        return;
      }

      throw createGateError('Access denied.', 403, 'FORBIDDEN');
    }

    case 'SUBMIT': {
      if (cycleStatus === 'LOCKED') {
        throw createGateError('Cycle is locked. No submissions are allowed.', 409, 'CYCLE_LOCKED');
      }

      if (targetDeptId === null && !isAdmin) {
        throw createGateError('Offerings without department are admin-only.', 403, 'FORBIDDEN');
      }

      // Deans (who are not HOD or admin) cannot submit
      if (!isAdmin && !isHodForDept) {
        if (isDeanForDept) {
          throw createGateError('Deans cannot submit department plans. Submissions must originate from HOD.', 403, 'FORBIDDEN');
        }
        throw createGateError('Access denied. Only department HOD or Administrator can submit.', 403, 'FORBIDDEN');
      }

      // HOD or Admin on behalf
      if (cycleStatus !== 'FACULTY_ENTRY') {
        throw createGateError(
          `Submissions are only permitted when cycle is in FACULTY_ENTRY (current: ${cycleStatus}).`,
          409,
          'CYCLE_STATE'
        );
      }

      if (subStatus && !['OPEN', 'RETURNED'].includes(subStatus)) {
        throw createGateError(
          `Cannot submit department plan in submission state "${subStatus}".`,
          409,
          'SUBMISSION_STATE'
        );
      }
      return;
    }

    case 'RETURN':
    case 'APPROVE': {
      if (cycleStatus === 'LOCKED') {
        throw createGateError('Cycle is locked. Submissions cannot be returned or approved.', 409, 'CYCLE_LOCKED');
      }

      if (targetDeptId === null && !isAdmin) {
        throw createGateError('Offerings without department are admin-only.', 403, 'FORBIDDEN');
      }

      if (!isAdmin && !isDeanForDept) {
        if (isHodForDept) {
          throw createGateError('HODs cannot return or approve submissions. Dean or Admin required.', 403, 'FORBIDDEN');
        }
        throw createGateError('Access denied. Only Dean or Administrator can return or approve submissions.', 403, 'FORBIDDEN');
      }

      if (!['FACULTY_ENTRY', 'UNDER_REVIEW'].includes(cycleStatus)) {
        throw createGateError(
          `Return/Approve only allowed when cycle is in FACULTY_ENTRY or UNDER_REVIEW (current: ${cycleStatus}).`,
          409,
          'CYCLE_STATE'
        );
      }

      if (subStatus !== 'SUBMITTED') {
        throw createGateError(
          `Only submissions in SUBMITTED state can be returned or approved (current: ${subStatus}).`,
          409,
          'SUBMISSION_STATE'
        );
      }
      return;
    }

    default: {
      if (isAdmin) return;
      throw createGateError(`Unrecognized or unauthorized planning action: ${action}`, 403, 'FORBIDDEN');
    }
  }
}

/**
 * Generates parameterised SQL snippet to restrict query scope by department.
 * Admin receives empty string (unscoped).
 *
 * @param {object} req - Express request
 * @param {string} [alias='o'] - table alias to qualify department_id
 * @returns {{ sql: string, replacements: object }}
 */
function scopeWhere(req, alias = 'o') {
  const scope = req?.planningScope;
  const user = req?.user;
  const isAdmin = (scope && scope.is_admin) || (user && user.role === 'admin');

  if (isAdmin) {
    return { sql: '', replacements: {} };
  }

  const scopeDepartmentIds = scope?.departments?.map(d => Number(d.id)).filter(id => !isNaN(id)) || [];
  if (scopeDepartmentIds.length > 0) {
    return {
      sql: ` AND ${alias}.department_id IN (:scopeDepartmentIds)`,
      replacements: { scopeDepartmentIds },
    };
  }

  return {
    sql: ' AND FALSE',
    replacements: {},
  };
}

/**
 * Non-throwing version of assert, returning boolean.
 *
 * @param {object} req - Express request
 * @param {string} action - planning action
 * @param {object} [ctx] - context { cycle, departmentId, submission }
 * @returns {boolean}
 */
function canDo(req, action, ctx = {}) {
  try {
    assert(req, { ...ctx, action });
    return true;
  } catch {
    return false;
  }
}

module.exports = {
  assert,
  scopeWhere,
  canDo,
};
