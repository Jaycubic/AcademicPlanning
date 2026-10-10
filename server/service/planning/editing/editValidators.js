// server/service/planning/editing/editValidators.js
'use strict';

const SUPPORTED_OPERATIONS = new Set([
  'SET_CAPACITY',
  'REBALANCE_SECTIONS',
  'ADD_SECTION',
  'CANCEL_SECTION',
  'RESTORE_SECTION',
  'SET_SECTION_ID',
  'RELETTER_SECTIONS',
  'MERGE_SECTIONS',
  'UNMERGE_SECTION',
  'SET_REMARK',
  'CLEAR_REMARK',
  'SET_MAJOR_ATTRIBUTE',
  'SET_MINOR_ATTRIBUTE',
  'LOCK_ROWS',
  'UNLOCK_ROWS',
  // Phase 8 Faculty operations
  'SET_PRIMARY_FACULTY',
  'CLEAR_PRIMARY_FACULTY',
  'SET_SECONDARY_FACULTY',
  'CLEAR_SECONDARY_FACULTY',
  'SET_FACULTY_TYPE',
  'SET_FACULTY_CREDITS',
]);

/**
 * Validates operation payload structure.
 * @param {object} operation
 */
function validateOperationType(operation) {
  if (!operation || typeof operation !== 'object') {
    const err = new Error('Operation must be an object with type and optional value.');
    err.code = 'INVALID_OPERATION';
    err.http = 400;
    throw err;
  }

  const type = String(operation.type || '').trim().toUpperCase();
  if (!SUPPORTED_OPERATIONS.has(type)) {
    const err = new Error(`Unsupported operation type: '${type}'. Allowed: ${Array.from(SUPPORTED_OPERATIONS).join(', ')}`);
    err.code = 'UNSUPPORTED_OPERATION';
    err.http = 400;
    throw err;
  }

  return type;
}

/**
 * Validates cycle state before mutation.
 * @param {object} cycle
 */
function validateCycleState(cycle) {
  if (!cycle) {
    const err = new Error('Planning cycle not found.');
    err.code = 'NOT_FOUND';
    err.http = 404;
    throw err;
  }

  if (cycle.status === 'LOCKED') {
    const err = new Error('This planning cycle is locked and cannot be edited.');
    err.code = 'CYCLE_LOCKED';
    err.http = 409;
    throw err;
  }
}

/**
 * Validates optimistic concurrency revision on target records.
 * @param {object} target - PlanSection or PlanOffering
 * @param {number|undefined} expectedRevision
 */
function validateRevision(target, expectedRevision) {
  if (expectedRevision !== undefined && expectedRevision !== null) {
    const expected = parseInt(expectedRevision, 10);
    const actual = parseInt(target.revision, 10) || 0;
    if (actual !== expected) {
      const err = new Error(`Edit conflict: row was modified by another user (expected revision ${expected}, current is ${actual}).`);
      err.code = 'EDIT_CONFLICT';
      err.http = 409;
      err.details = {
        id: target.id,
        expected_revision: expected,
        current_revision: actual,
      };
      throw err;
    }
  }
}

/**
 * Checks whether rows are locked and whether the user is authorized to mutate them.
 * @param {Array<object>} targets
 * @param {string} operationType
 * @param {object} user
 * @param {object} scope
 */
function validateLockedRows(targets, operationType, user, scope) {
  const isAdmin = (scope && scope.is_admin) || (user && user.role === 'admin');

  // UNLOCK_ROWS and admin bypass locked rows check
  if (operationType === 'UNLOCK_ROWS' || isAdmin) {
    return;
  }

  const lockedTargets = targets.filter(t => t.locked);
  if (lockedTargets.length > 0) {
    const err = new Error(`${lockedTargets.length} matched row(s) are locked and cannot be edited without admin privileges.`);
    err.code = 'LOCKED_ROWS';
    err.http = 409;
    err.details = {
      locked_ids: lockedTargets.map(t => t.id),
      count: lockedTargets.length,
    };
    throw err;
  }
}

/**
 * Validates specific operation values.
 * @param {string} type
 * @param {any} value
 */
function validateOperationValue(type, value) {
  switch (type) {
    case 'SET_CAPACITY': {
      const cap = parseInt(value, 10);
      if (isNaN(cap) || cap < 1 || cap > 1000) {
        const err = new Error('Capacity must be an integer between 1 and 1000.');
        err.code = 'INVALID_CAPACITY';
        err.http = 400;
        throw err;
      }
      return cap;
    }

    case 'SET_REMARK': {
      if (value === null || value === undefined) return '';
      const rem = String(value).trim();
      if (rem.length > 500) {
        const err = new Error('Remark must not exceed 500 characters.');
        err.code = 'INVALID_REMARK';
        err.http = 400;
        throw err;
      }
      return rem;
    }

    case 'CLEAR_REMARK':
      return null;

    case 'SET_SECTION_ID': {
      const sid = String(value || '').trim().toUpperCase();
      if (!sid || sid.length > 40) {
        const err = new Error('Section ID must be between 1 and 40 characters.');
        err.code = 'INVALID_SECTION_ID';
        err.http = 400;
        throw err;
      }
      return sid;
    }

    case 'SET_MAJOR_ATTRIBUTE':
    case 'SET_MINOR_ATTRIBUTE': {
      if (!value) return null;
      return String(value).trim();
    }

    case 'REBALANCE_SECTIONS': {
      const cap = value?.capacity !== undefined ? parseInt(value.capacity, 10) : 40;
      if (isNaN(cap) || cap < 1 || cap > 1000) {
        const err = new Error('Resection capacity must be an integer between 1 and 1000.');
        err.code = 'INVALID_CAPACITY';
        err.http = 400;
        throw err;
      }
      return {
        capacity: cap,
        strategy: value?.strategy || 'FILL_THEN_REBALANCE',
        min_tail_ratio: value?.min_tail_ratio !== undefined ? parseFloat(value.min_tail_ratio) : 0.75,
      };
    }

    default:
      return value;
  }
}

module.exports = {
  SUPPORTED_OPERATIONS,
  validateOperationType,
  validateCycleState,
  validateRevision,
  validateLockedRows,
  validateOperationValue,
};
