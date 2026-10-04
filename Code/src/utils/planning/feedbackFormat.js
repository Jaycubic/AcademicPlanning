// src/utils/planning/feedbackFormat.js
/**
 * Formatting helpers for faculty feedback display.
 */

/**
 * Formats a numeric average.
 * @param {number|null} v - Raw average (e.g. 4.4)
 * @param {number} [scaleMax=5]
 * @returns {string} e.g. "4.4/5"
 */
export function formatAvg(v, scaleMax = 5) {
  if (v == null || isNaN(v)) return '—';
  return `${Number(v).toFixed(1)}/${scaleMax}`;
}

/**
 * Maps a feedback band to a Chakra colorScheme.
 * @param {'GOOD'|'OK'|'LOW'|null} band
 * @returns {string}
 */
export function bandColor(band) {
  switch (band) {
    case 'GOOD': return 'green';
    case 'OK':   return 'yellow';
    case 'LOW':  return 'red';
    default:     return 'gray';
  }
}

/**
 * Returns a trend icon name (Heroicons) based on the trend direction.
 * @param {'UP'|'DOWN'|'FLAT'|null} trend
 * @returns {{ icon: string, color: string }}
 */
export function trendIcon(trend) {
  switch (trend) {
    case 'UP':   return { icon: 'ArrowTrendingUpIcon', color: 'green.500' };
    case 'DOWN': return { icon: 'ArrowTrendingDownIcon', color: 'red.500' };
    default:     return { icon: null, color: 'gray.400' };
  }
}

/**
 * Builds a tooltip string for a feedback light-summary object.
 * @param {{ avg, scaleMax, responses, terms, latestTerm }} light
 * @returns {string}
 */
export function tooltipText(light) {
  if (!light) return 'No end-term feedback on record (new or visiting faculty)';
  const { avg, scaleMax = 5, responses, terms, latestTerm } = light;
  const avgStr = formatAvg(avg, scaleMax);
  const parts = [];
  if (latestTerm) parts.push(`Latest ${latestTerm}: ${avgStr}`);
  if (responses != null) parts.push(`${responses} responses`);
  if (terms != null) parts.push(`${terms} terms`);
  return parts.join(' · ') || avgStr;
}
