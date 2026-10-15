// server/service/planning/crosslist/ruleParser.js
'use strict';

/**
 * Known typos in course codes from legacy entry.
 */
const KNOWN_TYPOS = {
  S0CY281: 'SOCY281',
};

/**
 * Normalizes a single course code:
 * - Upper-cases and trims
 * - Corrects known typos
 * @param {string} code
 * @returns {string}
 */
function normalizeCourseCode(code) {
  if (!code) return '';
  let clean = String(code).trim().toUpperCase();
  // Strip any accidental wrapping punctuation
  clean = clean.replace(/^[(\["']+|[)\]"']+$/g, '');
  if (KNOWN_TYPOS[clean]) {
    clean = KNOWN_TYPOS[clean];
  }
  return clean;
}

/**
 * Parses and normalizes negative prerequisite / cross-listing conflict codes.
 * Splits on ',', '/', ';', trims, upper-cases, deduplicates, and fixes known typos.
 *
 * @param {string|string[]|null|undefined} input
 * @returns {string[]} Sorted array of unique, normalized course codes
 */
function parseConflictCodes(input) {
  if (!input) return [];

  let rawList = [];
  if (Array.isArray(input)) {
    for (const item of input) {
      if (typeof item === 'string') {
        rawList.push(...item.split(/[,/;]+/));
      } else if (item) {
        rawList.push(String(item));
      }
    }
  } else if (typeof input === 'string') {
    rawList = input.split(/[,/;]+/);
  } else {
    rawList = [String(input)];
  }

  const resultSet = new Set();
  for (const raw of rawList) {
    const normalized = normalizeCourseCode(raw);
    if (normalized.length > 0) {
      resultSet.add(normalized);
    }
  }

  return Array.from(resultSet).sort();
}

module.exports = {
  normalizeCourseCode,
  parseConflictCodes,
  KNOWN_TYPOS,
};
