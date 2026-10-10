// server/service/planning/generation/generationContext.js
'use strict';

const ALLOWED_STAGES = [
  'LOAD_INPUTS',
  'BUILD_PLAN',
  'CALCULATE_SECTIONS',
  'VALIDATE_PLAN',
  'SAVE_PLAN',
  'FINALIZE',
];

/**
 * Creates an in-memory generation context for a single direct generation request.
 * The context is request-local only — no heartbeat rows are written to Redis.
 *
 * @param {object} params
 * @param {object} params.cycle - PlanCycle instance or plain object
 * @param {object} [params.actor] - User triggering the generation { userId, username, role }
 * @param {string|null} [params.requestId=null] - Request tracing ID
 * @param {object} [params.options={}] - Normalized generation options
 * @param {object} [params.services={}] - Injected services/engine delegates
 * @returns {object} Generation context
 */
function createGenerationContext({ cycle = {}, actor = {}, requestId = null, options = {}, services = {} } = {}) {
  const actorObj = {
    userId: actor?.userId !== undefined ? actor.userId : (actor?.id !== undefined ? actor.id : null),
    username: actor?.username || null,
    role: actor?.role || (Array.isArray(actor?.roles) ? actor.roles[0] : null),
  };

  return {
    cycle: cycle || null,
    cycleId: cycle.id !== undefined ? cycle.id : null,
    academicYear: cycle.academic_year || cycle.academicYear || '',
    annexureAcademicYear: cycle.annexure_academic_year || cycle.annexureAcademicYear || cycle.academic_year || '',
    actor: actorObj,
    requestId: requestId || null,
    options: options || {},
    startedAt: new Date().toISOString(),
    progress: {
      stage: 'LOAD_INPUTS',
      message: 'Initializing plan generation',
    },
    warnings: [],
    services: services || {},
  };
}

/**
 * Updates the in-memory progress of generation context.
 *
 * @param {object} context - Generation context
 * @param {string} stage - One of ALLOWED_STAGES
 * @param {string} message - Human-readable description of current work
 */
function setGenerationProgress(context, stage, message) {
  if (!context || !context.progress) return;
  if (!ALLOWED_STAGES.includes(stage)) {
    throw new Error(`Invalid generation stage: "${stage}". Allowed: ${ALLOWED_STAGES.join(', ')}`);
  }
  context.progress.stage = stage;
  context.progress.message = message || '';
}

/**
 * Adds a non-fatal warning to generation context.
 *
 * @param {object} context - Generation context
 * @param {string} code - Warning code (e.g., 'MISSING_ANNEXURE_ROW')
 * @param {string} message - Explanation
 * @param {object} [details={}] - Additional metadata
 */
function addGenerationWarning(context, code, message, details = {}) {
  if (!context || !Array.isArray(context.warnings)) return;
  context.warnings.push({
    code: String(code),
    message: String(message),
    details: details || {},
  });
}

module.exports = {
  ALLOWED_STAGES,
  createGenerationContext,
  setGenerationProgress,
  addGenerationWarning,
};
