// src/utils/planning/reportFormat.js

/**
 * Formats a numeric value with thousands separators.
 * @param {number|string|null|undefined} val
 * @param {string} [fallback='—']
 * @returns {string}
 */
export function formatNumber(val, fallback = '—') {
  if (val === null || val === undefined || val === '') return fallback;
  const num = typeof val === 'number' ? val : Number(val);
  if (isNaN(num)) return fallback;
  return num.toLocaleString();
}

/**
 * Formats credits: strips unnecessary trailing .0
 * @param {number|string|null|undefined} val
 * @param {string} [fallback='0']
 * @returns {string}
 */
export function formatCredits(val, fallback = '0') {
  if (val === null || val === undefined || val === '') return fallback;
  const num = typeof val === 'number' ? val : parseFloat(val);
  if (isNaN(num)) return fallback;
  return Number.isInteger(num) ? num.toString() : num.toFixed(1);
}

/**
 * Formats a delta with explicit +/- sign.
 * @param {number|string|null|undefined} delta
 * @returns {string}
 */
export function formatDelta(delta) {
  if (delta === null || delta === undefined || delta === '') return '0';
  const num = typeof delta === 'number' ? delta : parseFloat(delta);
  if (isNaN(num)) return '0';
  if (num > 0) return `+${formatCredits(num)}`;
  return formatCredits(num);
}

/**
 * Formats a percentage.
 * @param {number|string|null|undefined} val
 * @param {number} [decimals=0]
 * @returns {string}
 */
export function formatPercent(val, decimals = 0) {
  if (val === null || val === undefined || val === '') return '0%';
  const num = typeof val === 'number' ? val : parseFloat(val);
  if (isNaN(num)) return '0%';
  return `${num.toFixed(decimals)}%`;
}
