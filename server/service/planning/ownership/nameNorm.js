// server/service/planning/ownership/nameNorm.js
'use strict';

/**
 * Normalises an organisation unit / department / area name for deterministic matching.
 * Rules:
 *   1. lowercase
 *   2. trim
 *   3. replace '&' with ' and '
 *   4. remove all characters except letters, digits, and spaces
 *   5. collapse consecutive whitespace to a single space and trim
 *
 * @param {string|any} s
 * @returns {string}
 */
function normName(s) {
  if (s == null) return '';
  const str = String(s).toLowerCase().trim();
  if (!str) return '';

  return str
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

module.exports = {
  normName,
};
