// src/utils/planning/creditSplit.js
/**
 * Credit split utilities for Primary / Secondary faculty assignment.
 */

/**
 * Default PF credits when there is no SF.
 * @param {number} C - Total course credits
 * @param {boolean} hasSf - Whether there is a secondary faculty
 * @returns {number}
 */
export function defaultCredits(C, hasSf) {
  if (!hasSf) return C;
  // Default split: PF gets ceil(C/2) rounded to nearest 0.5
  return roundHalf(C / 2);
}

/**
 * Returns {pf, sf} credits for a given PF allocation.
 * @param {number} C - Total course credits
 * @param {number} pfCredits
 * @returns {{ pf: number, sf: number }}
 */
export function splitFor(C, pfCredits) {
  const pf = clamp(pfCredits, 0.5, C);
  const sf = roundHalf(C - pf);
  return { pf, sf };
}

/**
 * Checks if a credit value is a valid multiple of 0.5.
 * @param {number} x
 * @returns {boolean}
 */
export function isValidStep(x) {
  if (typeof x !== 'number' || isNaN(x) || x < 0) return false;
  return Math.round(x * 2) === x * 2;
}

/**
 * Clamps value between min and max.
 */
export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/** Round to nearest 0.5 */
function roundHalf(n) {
  return Math.round(n * 2) / 2;
}
