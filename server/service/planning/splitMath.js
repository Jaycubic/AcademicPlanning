// server/service/planning/splitMath.js
'use strict';

/**
 * Pure integer arithmetic helpers for flexible sectioning split plans.
 * Normative according to Phase 14 §2.
 */

/**
 * Distribute N students into k equal-as-possible sections.
 * Requires 1 <= k <= N (or returns [] when N == 0).
 *
 * @param {number} N
 * @param {number} k
 * @returns {number[]}
 */
function evenSizes(N, k) {
  if (N === 0) return [];
  if (k < 1 || k > N) {
    const err = new Error(`Invalid section count k=${k} for N=${N}`);
    err.code = 'ERROR';
    throw err;
  }

  const base = Math.floor(N / k);
  const extra = N % k;
  const res = [];

  for (let idx = 0; idx < k; idx++) {
    if (idx < extra) {
      res.push(base + 1);
    } else {
      res.push(base);
    }
  }

  return res;
}

/**
 * Computes sizes using FILL_THEN_REBALANCE strategy.
 *
 * @param {number} enrolled
 * @param {number} cap
 * @param {number} minTailPct - 0..=100
 * @returns {number[]}
 */
function planSizesFillThenRebalance(enrolled, cap, minTailPct = 75) {
  if (cap <= 0) {
    const err = new Error('cap must be greater than 0');
    err.code = 'ERROR';
    throw err;
  }
  if (enrolled === 0) return [];

  const q = Math.floor(enrolled / cap);
  const r = enrolled % cap;

  if (q === 0) {
    return [enrolled];
  }

  if (r === 0) {
    return Array(q).fill(cap);
  }

  // Integer ceiling division for min_tail: ceil(min_tail_pct * cap / 100)
  const min_tail = Math.floor((minTailPct * cap + 99) / 100);

  if (r >= min_tail) {
    const res = Array(q).fill(cap);
    res.push(r);
    return res;
  } else {
    // Rebalance last full section + remainder across two sections
    const res = Array(q - 1).fill(cap);
    const t = cap + r;
    const hi = Math.floor((t + 1) / 2);
    const lo = Math.floor(t / 2);
    res.push(hi);
    res.push(lo);
    return res;
  }
}

/**
 * Computes section sizes for a given SplitPlan and enrolled student count N.
 *
 * @param {object} plan
 * @param {string} plan.mode - 'TARGET_SIZE' | 'SECTION_COUNT' | 'CUSTOM'
 * @param {number} [plan.size]
 * @param {string} [plan.balance] - 'EVEN' | 'FILL_THEN_REBALANCE'
 * @param {number} [plan.count]
 * @param {number[]} [plan.sizes]
 * @param {number} N - Enrolled students
 * @param {number} [minTailPct=75]
 * @returns {number[]}
 */
function sizesFor(plan, N, minTailPct = 75) {
  if (!plan || typeof plan !== 'object') {
    const err = new Error('plan must be an object');
    err.code = 'INVALID';
    throw err;
  }

  const mode = String(plan.mode || '').toUpperCase();

  switch (mode) {
    case 'TARGET_SIZE': {
      if (N === 0) return [];
      const size = parseInt(plan.size, 10);
      if (isNaN(size) || size < 1) {
        const err = new Error('TARGET_SIZE requires size >= 1');
        err.code = 'INVALID';
        throw err;
      }
      const balance = String(plan.balance || 'EVEN').toUpperCase();
      if (balance === 'FILL_THEN_REBALANCE') {
        return planSizesFillThenRebalance(N, size, minTailPct);
      }
      // EVEN: k = ceil(N / size)
      const k = Math.floor((N + size - 1) / size);
      return evenSizes(N, k);
    }

    case 'SECTION_COUNT': {
      if (N === 0) return [];
      const count = parseInt(plan.count, 10);
      if (isNaN(count) || count < 1 || count > N) {
        const err = new Error(`SECTION_COUNT requires 1 <= count <= N (got ${count} for N=${N})`);
        err.code = 'ERROR';
        throw err;
      }
      return evenSizes(N, count);
    }

    case 'CUSTOM': {
      const sizes = Array.isArray(plan.sizes) ? plan.sizes : [];
      const sum = sizes.reduce((acc, s) => acc + s, 0);
      const allValid = sizes.length > 0 && sizes.every((s) => typeof s === 'number' && s >= 1);

      if (!allValid || sum !== N) {
        const err = new Error(`CUSTOM split sum ${sum} does not equal N=${N}`);
        err.code = 'STALE';
        throw err;
      }
      return sizes.slice();
    }

    default: {
      const err = new Error(`Unsupported plan mode: ${plan.mode}`);
      err.code = 'INVALID';
      throw err;
    }
  }
}

/**
 * Calculates bounds [kMin, kMax] for section count sliders.
 *
 * @param {number} N
 * @param {number} minSize
 * @param {number} maxSize
 * @returns {[number, number]}
 */
function kBounds(N, minSize, maxSize) {
  if (N === 0) return [0, 0];
  if (N < minSize) return [1, 1];

  const kMin = Math.floor((N + maxSize - 1) / maxSize);
  const kMax = Math.max(kMin, Math.floor(N / minSize));

  return [kMin, kMax];
}

/**
 * Moves divider i by d within [minSize] boundaries.
 * i is 1-based divider between section i and section i+1.
 *
 * @param {number[]} sizes
 * @param {number} i - 1-based index (1 <= i < sizes.length)
 * @param {number} d - Delta move
 * @param {number} minSize
 * @returns {number[]} new sizes
 */
function moveDivider(sizes, i, d, minSize = 10) {
  if (i < 1 || i >= sizes.length) {
    return sizes.slice();
  }

  const s1 = sizes[i - 1];
  const s2 = sizes[i];

  // s1 + d >= minSize => d >= minSize - s1
  // s2 - d >= minSize => d <= s2 - minSize
  const minD = minSize - s1;
  const maxD = s2 - minSize;

  const clampedD = Math.max(minD, Math.min(d, maxD));

  const next = sizes.slice();
  next[i - 1] = s1 + clampedD;
  next[i] = s2 - clampedD;

  return next;
}

/**
 * Computes descriptive statistics for a section size distribution.
 *
 * @param {number[]} sizes
 * @param {number} [headroom=0]
 * @returns {object}
 */
function stats(sizes, headroom = 0) {
  const count = sizes.length;
  if (count === 0) {
    return {
      count: 0,
      min: 0,
      max: 0,
      spread: 0,
      avg: 0,
      seats: 0,
      utilisation: 1.0,
      emptySeats: 0,
    };
  }

  const N = sizes.reduce((acc, s) => acc + s, 0);
  const min = Math.min(...sizes);
  const max = Math.max(...sizes);
  const spread = max - min;
  const avg = Number((N / count).toFixed(1));
  const seats = sizes.reduce((acc, s) => acc + s + headroom, 0);
  const utilisation = seats > 0 ? Number((N / seats).toFixed(3)) : 1.0;
  const emptySeats = seats - N;

  return {
    count,
    min,
    max,
    spread,
    avg,
    seats,
    utilisation,
    emptySeats,
  };
}

module.exports = {
  evenSizes,
  planSizesFillThenRebalance,
  sizesFor,
  kBounds,
  moveDivider,
  stats,
};
