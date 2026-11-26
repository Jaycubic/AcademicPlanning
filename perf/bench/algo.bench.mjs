// perf/bench/algo.bench.mjs - micro/meso benchmarks of the pure (DB-free) planning algorithms.
// Deterministic synthetic data (seeded PRNG) so runs are comparable. Output: JSON on stdout (and
// reports/perf-algo/bench.json when run via ci/perf-algo.mjs). No network, no database.
//
//   node perf/bench/algo.bench.mjs [--scale 1]      (scale multiplies the data size)
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(path.join(ROOT, 'server', 'package.json'));
const planning = (p) => require(path.join(ROOT, 'server', 'service', 'planning', p));

const { resolveStudentConflicts } = planning('allocation/conflictResolver');
const { buildIndex } = planning('crosslist/conflictIndex');
const { classify, decideStatus, compareSourcePriority } = planning('allocation/allocationRules');

const scaleArg = process.argv.indexOf('--scale');
const SCALE = scaleArg > -1 ? Number(process.argv[scaleArg + 1]) : 1;

// mulberry32: tiny deterministic PRNG
function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rand = rng(20261126);
const pick = (a) => a[Math.floor(rand() * a.length)];

const MAJORS = ['Computer Science', 'Economics', 'Psychology', 'Finance', 'Marketing', 'Biology', 'Design', 'Law'];
const PREFIX = ['CS', 'ECO', 'PSY', 'FIN', 'MKT', 'BIO', 'DES', 'LAW', 'ENG', 'MAT'];
const code = () => `${pick(PREFIX)}${100 + Math.floor(rand() * 400)}`;

function bench(name, fn, { warmup = 1, runs = 5 } = {}) {
  for (let i = 0; i < warmup; i++) fn();
  const times = [];
  let result;
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    result = fn();
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  const median = times[Math.floor(times.length / 2)];
  return { name, median_ms: +median.toFixed(3), min_ms: +times[0].toFixed(3), max_ms: +times[times.length - 1].toFixed(3), runs, result };
}

// ---- data -----------------------------------------------------------------------------------
const NUM_RULES = 400 * SCALE;
const rules = Array.from({ length: NUM_RULES }, (_, i) => {
  const a = code();
  return { id: i + 1, batch: 'UG2024', major: rand() < 0.6 ? pick(MAJORS) : null, minor: null, course_code: a, conflict_codes: [code(), code()], status: 'ACTIVE' };
});
const STUDENTS = 5000 * SCALE;
const students = Array.from({ length: STUDENTS }, (_, i) => ({
  student_id: `S${i}`, batch: 'UG2024', major: pick(MAJORS), secondaryMajor: null, minor: null,
}));
const rowsFor = () => Array.from({ length: 8 + Math.floor(rand() * 6) }, (_, j) => ({
  id: j, course_code: code(), alloc_class: rand() < 0.5 ? 'CORE' : 'ELECTIVE', status: 'ELIGIBLE', locked: rand() < 0.05, conflict_with: [],
}));
const studentRows = students.map(rowsFor);
const annexureRows = Array.from({ length: 50_000 * SCALE }, () => ({
  attribute: pick(['CORE', 'core ', 'ELECTIVE', 'Liberal Education', 'CAPSTONE', 'Foundation Core', 'VALUE ADDED COURSES', 'other']),
}));

// ---- benchmarks -----------------------------------------------------------------------------
const results = [];
results.push(bench(`buildIndex(${NUM_RULES} rules)`, () => { buildIndex(rules); return rules.length; }));
const index = buildIndex(rules);

results.push(bench(`resolveStudentConflicts x ${STUDENTS} students (~10 rows each)`, () => {
  let blocked = 0;
  for (let i = 0; i < students.length; i++) {
    const out = resolveStudentConflicts(students[i], studentRows[i], new Set(), index);
    for (const r of out) if (r.status === 'BLOCKED_NEGATIVE') blocked++;
  }
  return blocked;
}));

results.push(bench(`classify+decideStatus x ${annexureRows.length}`, () => {
  let core = 0;
  for (const r of annexureRows) if (decideStatus(classify(r)) === 'ALLOCATED') core++;
  return core;
}));

results.push(bench('compareSourcePriority sort x 200k', () => {
  const arr = Array.from({ length: 200_000 }, () => ({ s: pick(['MAJOR', 'SECONDARY_MAJOR', 'MINOR', 'BATCH_WIDE']) }));
  arr.sort((a, b) => compareSourcePriority(a.s, b.s));
  return arr.length;
}));

const out = {
  node: process.version, scale: SCALE, at: new Date().toISOString(),
  benchmarks: results.map(({ name, median_ms, min_ms, max_ms, runs, result }) => ({ name, median_ms, min_ms, max_ms, runs, checksum: result })),
};
console.log(JSON.stringify(out, null, 2));
