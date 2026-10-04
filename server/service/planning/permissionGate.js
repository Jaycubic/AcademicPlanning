// server/service/planning/permissionGate.js
'use strict';

/**
 * Permission gate for Planning Grid operations.
 * Phase 4 INITIAL admin-only implementation.
 * Phase 5 will take ownership and expand internals for Dean/HOD scoped access.
 *
 * Exported signatures must remain strictly stable:
 * - assert(req, { action, cycle, departmentId })
 * - scopeWhere(req, alias)
 */

/**
 * Validates permissions for a requested planning action.
 * @param {object} req - Express request with req.user
 * @param {object} context
 * @param {'GRID_READ'|'STRUCT_EDIT'|'OFFERING_EDIT'|string} context.action
 * @param {object} [context.cycle] - PlanCycle instance or plain object
 * @param {number} [context.departmentId]
 * @throws {{ http: number, code: string, message: string }}
 */
function assert(req, { action, cycle, departmentId } = {}) {
  const role = req?.user?.role;

  // P4 rule: Only admin is permitted. Anyone else receives 403 FORBIDDEN.
  if (role !== 'admin') {
    const err = new Error('Access denied. Administrator privileges required.');
    err.http = 403;
    err.code = 'FORBIDDEN';
    throw err;
  }

  // Check cycle state if a cycle is provided
  if (cycle) {
    const status = cycle.status;

    // LOCKED cycles forbid all structural edits and offering edits
    if (status === 'LOCKED') {
      const err = new Error('Cycle is locked. No edits are allowed.');
      err.http = 409;
      err.code = 'CYCLE_LOCKED';
      throw err;
    }

    // STRUCT_EDIT is not allowed in DRAFT status
    if (action === 'STRUCT_EDIT' && status === 'DRAFT') {
      const err = new Error('Structural edits cannot be performed while cycle is in DRAFT state.');
      err.http = 409;
      err.code = 'CYCLE_STATE';
      throw err;
    }
  }
}

/**
 * Generates parameterised SQL snippet to restrict query scope by department.
 * For admin, returns empty SQL.
 * @param {object} req - Express request
 * @param {string} [alias='o'] - table alias to qualify department_id
 * @returns {{ sql: string, replacements: object }}
 */
function scopeWhere(req, alias = 'o') {
  const role = req?.user?.role;

  // Admin has unscoped visibility across all departments
  if (role === 'admin') {
    return { sql: '', replacements: {} };
  }

  // Future-proof for Phase 5: HOD / Dean scope if departments attached to user
  const scopeDepartmentIds = req?.user?.departmentIds || (req?.user?.departmentId ? [req.user.departmentId] : []);
  if (scopeDepartmentIds.length > 0) {
    return {
      sql: ` AND ${alias}.department_id = ANY(:scopeDepartmentIds)`,
      replacements: { scopeDepartmentIds },
    };
  }

  // Non-admin without department assignment is blocked
  return {
    sql: ' AND 1 = 0',
    replacements: {},
  };
}

module.exports = {
  assert,
  scopeWhere,
};
