// node --test perf/load/stats.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { percentile, summarize, verdict } from './stats.mjs';

test('percentile uses nearest-rank on sorted samples', () => {
  const xs = Array.from({ length: 100 }, (_, i) => i + 1); // 1..100
  assert.equal(percentile(xs, 50), 50);
  assert.equal(percentile(xs, 95), 95);
  assert.equal(percentile(xs, 99), 99);
  assert.equal(percentile([], 95), null);
});

test('summarize counts errors (non-2xx/3xx and network failures) and throughput', () => {
  const samples = [
    { ms: 10, status: 200 }, { ms: 20, status: 200 }, { ms: 30, status: 503 }, { ms: 40, status: 0 },
  ];
  const s = summarize(samples, 2000);
  assert.equal(s.n, 4);
  assert.equal(s.errors, 2);
  assert.equal(s.errorRate, 0.5);
  assert.equal(s.rps, 2);
  assert.equal(s.p50, 20);
});

test('summarize handles very large sample sets (no spread-argument stack overflow)', () => {
  const samples = Array.from({ length: 300000 }, (_, i) => ({ ms: i % 1000, status: 200 }));
  const s = summarize(samples, 1000);
  assert.equal(s.max, 999);
  assert.equal(s.n, 300000);
});

test('Recorder keeps exact counts while bounding stored latency samples', async () => {
  const { Recorder } = await import('./stats.mjs');
  const r = new Recorder(1000);
  for (let i = 0; i < 50000; i++) r.add('a', i % 100, i % 10 === 0 ? 500 : 200, 10);
  const s = r.summary('a', 10000);
  assert.equal(s.n, 50000);
  assert.equal(s.errors, 5000);
  assert.equal(s.errorRate, 0.1);
  assert.equal(s.rps, 5000);
  assert.ok(r.stored('a') <= 1000);
  assert.ok(s.p50 >= 40 && s.p50 <= 60, `p50=${s.p50}`);
  assert.equal(s.statuses[500], 5000);
});

test('verdict flags the first step that breaks an SLO', () => {
  assert.equal(verdict({ errorRate: 0.001, p95: 800 }, { maxErrorRate: 0.02, maxP95: 3000 }), 'ok');
  assert.equal(verdict({ errorRate: 0.05, p95: 800 }, { maxErrorRate: 0.02, maxP95: 3000 }), 'errors');
  assert.equal(verdict({ errorRate: 0, p95: 4000 }, { maxErrorRate: 0.02, maxP95: 3000 }), 'latency');
});
