// server/service/planning/__tests__/splitMath.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { sizesFor, kBounds, moveDivider, stats } = require('../splitMath');

const vectorsPath = path.resolve(__dirname, '../__fixtures__/split_vectors.json');
const vectors = JSON.parse(fs.readFileSync(vectorsPath, 'utf8'));

test('splitMath: passes all shared test vectors in split_vectors.json', async (t) => {
  await t.test('sizes vectors', () => {
    for (const v of vectors.sizes) {
      if (v.expect === 'STALE') {
        assert.throws(
          () => sizesFor(v.plan, v.n, v.min_tail_pct),
          (err) => err.code === 'STALE',
          `Expected STALE for n=${v.n}, plan=${JSON.stringify(v.plan)}`
        );
      } else if (v.expect === 'ERROR') {
        assert.throws(
          () => sizesFor(v.plan, v.n, v.min_tail_pct),
          (err) => err.code === 'ERROR',
          `Expected ERROR for n=${v.n}, plan=${JSON.stringify(v.plan)}`
        );
      } else {
        const actual = sizesFor(v.plan, v.n, v.min_tail_pct);
        assert.deepEqual(
          actual,
          v.expect,
          `Mismatch for n=${v.n}, plan=${JSON.stringify(v.plan)}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(v.expect)}`
        );
      }
    }
  });

  await t.test('bounds vectors', () => {
    for (const v of vectors.bounds) {
      const actual = kBounds(v.n, v.min, v.max);
      assert.deepEqual(
        actual,
        v.expect,
        `Mismatch for n=${v.n}, min=${v.min}, max=${v.max}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(v.expect)}`
      );
    }
  });

  await t.test('divider_moves vectors', () => {
    for (const v of vectors.divider_moves) {
      const actual = moveDivider(v.sizes, v.i, v.d, v.min);
      assert.deepEqual(
        actual,
        v.expect,
        `Mismatch for sizes=${JSON.stringify(v.sizes)}, i=${v.i}, d=${v.d}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(v.expect)}`
      );
    }
  });

  await t.test('stats computation', () => {
    const s = stats([37, 37, 37], 2);
    assert.equal(s.count, 3);
    assert.equal(s.min, 37);
    assert.equal(s.max, 37);
    assert.equal(s.spread, 0);
    assert.equal(s.avg, 37.0);
    assert.equal(s.seats, 117); // 37*3 + 2*3 = 111 + 6
    assert.equal(s.emptySeats, 6);
  });
});
