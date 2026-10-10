// server/service/planning/generation/generationErrors.js
'use strict';

/**
 * Standard error codes and HTTP status mappings for planning generation.
 */
const STATUS_MAP = {
  CYCLE_NOT_FOUND: 404,
  CYCLE_LOCKED: 409,
  PLANNING_ALREADY_GENERATING: 409,
  PLANNING_INVALID_OPTIONS: 400,
  PLANNING_INPUT_MISSING: 422,
  PLANNING_INPUT_INCONSISTENT: 422,
  PLANNING_ENGINE_UNAVAILABLE: 503,
  PLANNING_ENGINE_INVALID_RESPONSE: 502,
  PLANNING_VALIDATION_FAILED: 422,
  PLANNING_PERSIST_FAILED: 500,
  GENERATION_ENGINE_NOT_IMPLEMENTED: 501,
};

/**
 * Returns HTTP status code for a generation error code.
 * @param {string} code
 * @returns {number}
 */
function httpStatusForGenerationError(code) {
  return STATUS_MAP[code] || 500;
}

/**
 * Custom error class for planning generation domain errors.
 */
class PlanningGenerationError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {object} [details={}]
   */
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'PlanningGenerationError';
    this.code = code;
    this.status = httpStatusForGenerationError(code);
    this.details = details || {};
  }
}

/**
 * Sanitizes details to ensure internal database queries, Sequelize stack traces,
 * or Rust internal stack traces are never leaked to the client.
 *
 * @param {object} [details={}]
 * @returns {object}
 */
function sanitizeDetails(details = {}) {
  if (!details || typeof details !== 'object') return {};
  const sanitized = { ...details };

  // Remove potential internal leaks
  delete sanitized.sql;
  delete sanitized.parameters;
  delete sanitized.stack;
  delete sanitized.parent;
  delete sanitized.original;

  return sanitized;
}

/**
 * Creates a normalized PlanningGenerationError.
 *
 * @param {string} code
 * @param {string} message
 * @param {object} [details={}]
 * @returns {PlanningGenerationError}
 */
function createGenerationError(code, message, details = {}) {
  return new PlanningGenerationError(code, message, sanitizeDetails(details));
}

/**
 * Formats an error into the canonical JSON error envelope:
 * {
 *   error: { code, message, details },
 *   meta: { request_id }
 * }
 *
 * @param {Error|PlanningGenerationError} err
 * @param {string|null} [requestId=null]
 * @returns {{ error: { code: string, message: string, details: object }, meta: { request_id: string|null } }}
 */
function formatErrorEnvelope(err, requestId = null) {
  if (err instanceof PlanningGenerationError) {
    return {
      error: {
        code: err.code,
        message: err.message,
        details: err.details || {},
      },
      meta: {
        request_id: requestId,
      },
    };
  }

  // Generic or unexpected error
  return {
    error: {
      code: err.code || 'PLANNING_PERSIST_FAILED',
      message: err.message || 'An unexpected error occurred during plan generation',
      details: sanitizeDetails(err.details || {}),
    },
    meta: {
      request_id: requestId,
    },
  };
}

module.exports = {
  PlanningGenerationError,
  createGenerationError,
  httpStatusForGenerationError,
  formatErrorEnvelope,
  STATUS_MAP,
};
