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

/**
 * Canonical normalisation for clean, resilient matching across organizational entities.
 * Rules:
 *   1. normName base normalization (lowercase, trim, & -> and, alphanumeric + spaces)
 *   2. strip leading affiliation prefixes (school of, department of, dept of, centre for, center for, division of)
 *   3. strip trailing affiliation suffixes (school, department, dept, division, centre, center)
 *   4. normalize academic synonyms / plural forms:
 *      - computing -> computer
 *      - computer sciences -> computer science
 *      - data sciences -> data science
 *      - mathematical sciences / maths / math -> mathematics
 *      - engg -> engineering
 *      - tech -> technology
 *      - ai -> artificial intelligence
 *      - ml -> machine learning
 *   5. collapse consecutive whitespace and trim
 *
 * @param {string|any} s
 * @returns {string}
 */
function canonicalNorm(s) {
  let str = normName(s);
  if (!str) return '';

  // Strip leading affiliation/unit prefixes
  str = str.replace(/^(school of|department of|dept of|centre for|center for|division of)\s+/g, '');

  // Strip trailing affiliation/unit suffixes
  str = str.replace(/\s+(school|department|dept|division|centre|center)$/g, '');

  // Normalize common academic synonyms and plural forms
  str = str
    .replace(/\bcomputing\b/g, 'computer')
    .replace(/\bcomputer sciences\b/g, 'computer science')
    .replace(/\bdata sciences\b/g, 'data science')
    .replace(/\bmathematical sciences\b/g, 'mathematics')
    .replace(/\bmaths\b/g, 'mathematics')
    .replace(/\bmath\b/g, 'mathematics')
    .replace(/\bengg\b/g, 'engineering')
    .replace(/\btech\b/g, 'technology')
    .replace(/\bai\b/g, 'artificial intelligence')
    .replace(/\bml\b/g, 'machine learning');

  return str.replace(/\s+/g, ' ').trim();
}

module.exports = {
  normName,
  canonicalNorm,
};
