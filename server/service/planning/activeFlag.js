// server/service/planning/activeFlag.js
'use strict';

const DEFAULT_ACTIVE_TOKENS = new Set(['yes', 'y', 'true', '1', 'active']);

/**
 * Checks if a value represents an "active" status token.
 * Case-insensitive comparison against allowed active tokens.
 *
 * @param {any} val - raw value to test
 * @param {object|Array<string>} [configOrTokens] - cycle.config, strength_filter, or array of active strings
 * @returns {boolean}
 */
function isActiveToken(val, configOrTokens) {
  if (val === null || val === undefined) return false;
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val === 1;

  const str = String(val).trim().toLowerCase();
  if (!str) return false;

  let activeTokens = DEFAULT_ACTIVE_TOKENS;
  if (configOrTokens) {
    if (Array.isArray(configOrTokens)) {
      activeTokens = new Set(configOrTokens.map(t => String(t).trim().toLowerCase()));
    } else if (Array.isArray(configOrTokens.active_values)) {
      activeTokens = new Set(configOrTokens.active_values.map(t => String(t).trim().toLowerCase()));
    } else if (configOrTokens.strength_filter && Array.isArray(configOrTokens.strength_filter.active_values)) {
      activeTokens = new Set(configOrTokens.strength_filter.active_values.map(t => String(t).trim().toLowerCase()));
    }
  }

  return activeTokens.has(str);
}

module.exports = {
  isActiveToken,
  DEFAULT_ACTIVE_TOKENS,
};
