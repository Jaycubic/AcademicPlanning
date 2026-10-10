// server/service/planning/generation/regenerationGuard.js
'use strict';

/**
 * Error class for regeneration guard violations.
 */
class RegenerationGuardError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'RegenerationGuardError';
    this.code = code;
  }
}

/**
 * Asserts that a cycle can be generated.
 * Throws RegenerationGuardError if generation is not allowed.
 *
 * @param {object} cycle - PlanCycle instance
 * @throws {RegenerationGuardError}
 */
function assertCanGenerate(cycle) {
  if (!cycle) {
    throw new RegenerationGuardError('CYCLE_NOT_FOUND', 'Cycle not found');
  }

  assertNotLocked(cycle);
}

/**
 * Asserts that a cycle can be regenerated.
 * Throws RegenerationGuardError if regeneration is not allowed.
 *
 * @param {object} cycle - PlanCycle instance
 * @param {object} options
 * @param {boolean} options.force - Whether to force regeneration
 * @param {object} options.actor - Actor information
 * @throws {RegenerationGuardError}
 */
function assertCanRegenerate(cycle, { force = true, actor } = {}) {
  if (!cycle) {
    throw new RegenerationGuardError('CYCLE_NOT_FOUND', 'Cycle not found');
  }

  assertNotLocked(cycle);

  // Under review cycles cannot be regenerated
  if (cycle.status === 'UNDER_REVIEW') {
    throw new RegenerationGuardError(
      'CYCLE_LOCKED_OR_UNDER_REVIEW',
      'Cycle is under review and cannot be regenerated'
    );
  }

  // Draft cycles can always be generated (not regeneration)
  if (cycle.status === 'DRAFT') {
    return;
  }

  // Sectioned or Faculty Entry cycles require force to be allowed (defaults to true unless explicitly false)
  if (cycle.status === 'SECTIONED' || cycle.status === 'FACULTY_ENTRY') {
    if (force === false) {
      throw new RegenerationGuardError(
        'CYCLE_ALREADY_GENERATED',
        `Cycle has already been generated (status: ${cycle.status}). Set force: true to regenerate.`
      );
    }

    // Check for non-privileged actor if role is provided
    if (actor && actor.role) {
      const roleUpper = String(actor.role).toUpperCase();
      const isPrivileged = ['ADMIN', 'DEAN', 'HOD'].includes(roleUpper);
      if (!isPrivileged) {
        throw new RegenerationGuardError(
          'INSUFFICIENT_PERMISSIONS',
          'Regeneration with force=true requires admin/dean/hod privileges'
        );
      }
    }
  }
}

/**
 * Asserts that a cycle is not locked.
 * Throws RegenerationGuardError if cycle is locked.
 *
 * @param {object} cycle - PlanCycle instance
 * @throws {RegenerationGuardError}
 */
function assertNotLocked(cycle) {
  if (cycle.status === 'LOCKED') {
    throw new RegenerationGuardError(
      'CYCLE_LOCKED',
      'Cycle is locked and cannot be mutated'
    );
  }
}

/**
 * Checks if a cycle can be regenerated without throwing.
 *
 * @param {object} cycle - PlanCycle instance
 * @param {object} options
 * @param {boolean} options.force - Whether to force regeneration
 * @param {object} options.actor - Actor information
 * @returns {boolean} True if regeneration is allowed
 */
function canRegenerate(cycle, { force, actor }) {
  try {
    assertCanRegenerate(cycle, { force, actor });
    return true;
  } catch (err) {
    if (err instanceof RegenerationGuardError) {
      return false;
    }
    throw err;
  }
}

module.exports = {
  RegenerationGuardError,
  assertCanGenerate,
  assertCanRegenerate,
  assertNotLocked,
  canRegenerate,
};
