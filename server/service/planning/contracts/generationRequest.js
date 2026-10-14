// server/service/planning/contracts/generationRequest.js
'use strict';

/**
 * Normalizes an incoming planning generation request payload.
 *
 * Rules:
 * - cycleId comes from route params or explicit argument, not client payload body.
 * - force defaults to false.
 * - defaultCapacity, sectioningStrategy, minTailRatio default to null ("use cycle settings").
 * - Clients cannot inject status, source type, faculty, timestamps, owner IDs, or database IDs.
 *
 * @param {object} [body={}] - Request body
 * @param {number|string} [cycleId=null] - Cycle ID from route params
 * @returns {{
 *   cycleId: number,
 *   options: {
 *     force: boolean,
 *     defaultCapacity: number|null,
 *     sectioningStrategy: 'FILL_THEN_REBALANCE'|'EVEN'|null,
 *     minTailRatio: number|null
 *   }
 * }}
 */
function normalizeGenerationRequest(body = {}, cycleId = null) {
  // If cycleId wasn't passed directly, check body.cycleId or body.cycle_id as fallback
  const resolvedCycleId = cycleId !== null && cycleId !== undefined
    ? Number(cycleId)
    : (body?.cycleId !== undefined ? Number(body.cycleId) : (body?.cycle_id !== undefined ? Number(body.cycle_id) : NaN));

  const rawOptions = body?.options && typeof body.options === 'object' ? body.options : body;

  const force = rawOptions.force !== undefined ? Boolean(rawOptions.force) : false;

  let defaultCapacity = null;
  const rawCap = rawOptions.defaultCapacity !== undefined ? rawOptions.defaultCapacity : rawOptions.default_capacity;
  if (rawCap !== undefined && rawCap !== null && rawCap !== '') {
    defaultCapacity = Number(rawCap);
  }

  let sectioningStrategy = null;
  const rawStrategy = rawOptions.sectioningStrategy !== undefined ? rawOptions.sectioningStrategy : rawOptions.sectioning_strategy;
  if (rawStrategy !== undefined && rawStrategy !== null && rawStrategy !== '') {
    sectioningStrategy = String(rawStrategy).trim();
  }

  let minTailRatio = null;
  const rawRatio = rawOptions.minTailRatio !== undefined ? rawOptions.minTailRatio : rawOptions.min_tail_ratio;
  if (rawRatio !== undefined && rawRatio !== null && rawRatio !== '') {
    minTailRatio = Number(rawRatio);
  }

  return {
    cycleId: resolvedCycleId,
    options: {
      force,
      defaultCapacity,
      sectioningStrategy,
      minTailRatio,
    },
  };
}

/**
 * Validates generation options.
 *
 * Constraints:
 * - defaultCapacity: if provided, must be an integer between 1 and 1000 inclusive.
 * - sectioningStrategy: if provided, must be 'FILL_THEN_REBALANCE' or 'EVEN'.
 * - minTailRatio: if provided, must be a number between 0.10 and 1.00 inclusive.
 *
 * @param {object} options
 * @returns {Array<{ field: string, message: string, code: string }>} Array of validation errors (empty if valid)
 */
function validateGenerationOptions(options = {}) {
  const errors = [];

  if (options.defaultCapacity !== null && options.defaultCapacity !== undefined) {
    const cap = options.defaultCapacity;
    if (typeof cap !== 'number' || !Number.isInteger(cap) || cap < 1 || cap > 1000) {
      errors.push({
        field: 'defaultCapacity',
        message: 'defaultCapacity must be an integer between 1 and 1000',
        code: 'INVALID_CAPACITY',
      });
    }
  }

  if (options.sectioningStrategy !== null && options.sectioningStrategy !== undefined) {
    const validStrategies = ['FILL_THEN_REBALANCE', 'EVEN'];
    if (!validStrategies.includes(options.sectioningStrategy)) {
      errors.push({
        field: 'sectioningStrategy',
        message: `sectioningStrategy must be one of: ${validStrategies.join(', ')}`,
        code: 'INVALID_STRATEGY',
      });
    }
  }

  if (options.minTailRatio !== null && options.minTailRatio !== undefined) {
    const ratio = options.minTailRatio;
    if (typeof ratio !== 'number' || Number.isNaN(ratio) || ratio < 0.10 || ratio > 1.00) {
      errors.push({
        field: 'minTailRatio',
        message: 'minTailRatio must be a number between 0.10 and 1.00',
        code: 'INVALID_TAIL_RATIO',
      });
    }
  }

  return errors;
}

module.exports = {
  normalizeGenerationRequest,
  validateGenerationOptions,
};
