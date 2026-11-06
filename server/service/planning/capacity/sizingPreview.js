// server/service/planning/capacity/sizingPreview.js
'use strict';

/**
 * Local fallback for section sizing when Rust service is unavailable.
 * Implements FillThenRebalance with min_tail_ratio matching Rust behavior.
 *
 * Algorithm:
 * 1. Calculate minimum sections: min_sections = ceil(demand / capacity)
 * 2. If min_sections === 0, return empty
 * 3. Calculate base capacity per section: base = floor(demand / min_sections)
 * 4. Calculate remainder: rem = demand % min_sections
 * 5. Apply min_tail_ratio: if base < capacity * min_tail_ratio, increase sections
 * 6. Distribute remainder across sections
 *
 * @param {number} demand - Total headcount
 * @param {number} capacity - Target capacity per section
 * @param {number} minTailRatio - Minimum tail ratio (default 0.75)
 * @returns {{ sections: number, sizes: number[] }}
 */
function calculateSectionSizes(demand, capacity, minTailRatio = 0.75) {
  if (!demand || demand <= 0) {
    return { sections: 0, sizes: [] };
  }

  if (!capacity || capacity <= 0) {
    capacity = 40; // default fallback
  }

  if (minTailRatio < 0.10) minTailRatio = 0.10;
  if (minTailRatio > 1.00) minTailRatio = 1.00;

  // Calculate minimum sections
  let sections = Math.ceil(demand / capacity);

  // Fill then rebalance: ensure tail sections meet min_tail_ratio
  let base = Math.floor(demand / sections);
  while (sections > 0 && base < capacity * minTailRatio) {
    sections--;
    if (sections === 0) {
      sections = 1;
      base = demand;
      break;
    }
    base = Math.floor(demand / sections);
  }

  // Distribute students
  const sizes = [];
  const remainder = demand % sections;
  for (let i = 0; i < sections; i++) {
    sizes.push(base + (i < remainder ? 1 : 0));
  }

  return { sections, sizes };
}

/**
 * Batch calculate section sizes for multiple courses.
 *
 * @param {Array<{ demand: number, capacity: number, min_tail_ratio?: number }>} items
 * @returns {Array<{ sections: number, sizes: number[] }>}
 */
function calculateBatchSizes(items) {
  return items.map(item => 
    calculateSectionSizes(item.demand, item.capacity, item.min_tail_ratio)
  );
}

function calculatePlanningHeadcount(allocatedStudents, taggedStudents = 0) {
  const allocated = Number(allocatedStudents);
  const tagged = Number(taggedStudents);
  return (Number.isFinite(allocated) ? allocated : 0)
    + (Number.isFinite(tagged) ? tagged : 0);
}

module.exports = {
  calculateSectionSizes,
  calculateBatchSizes,
  calculatePlanningHeadcount,
};
