// PERF-3 Algorithm benchmarks vs budgets. Runs perf/bench/algo.bench.mjs and fails when a benchmark exceeds
// its budget in ci/baselines/algo-budgets.json (budgets are deliberately generous - ~5x the measured time on a
// laptop - so they catch algorithmic regressions (e.g. the 45x conflict-map regression), not CI machine noise).
//   node ci/perf-algo.mjs                 gate
//   node ci/perf-algo.mjs --scale 4       bigger data
//   node ci/perf-algo.mjs --print         just print measured numbers
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, createReport, capture, reportDir } from './lib/tool.mjs';

const id = 'perf-algo';
const report = createReport(id);
const out = reportDir(id);
const scale = process.argv.includes('--scale') ? process.argv[process.argv.indexOf('--scale') + 1] : '1';

const r = capture('node', [path.join(ROOT, 'perf/bench/algo.bench.mjs'), '--scale', scale]);
if (r.status !== 0) { report.fail('benchmark run', r.stderr.slice(0, 400)); report.finish(); }
const data = JSON.parse(r.stdout);
fs.writeFileSync(path.join(out, 'bench.json'), JSON.stringify(data, null, 2));

const budgets = JSON.parse(fs.readFileSync(path.join(ROOT, 'ci/baselines/algo-budgets.json'), 'utf8'));
for (const b of data.benchmarks) {
  const key = Object.keys(budgets.budgets_ms).find((k) => b.name.startsWith(k));
  const budget = key ? budgets.budgets_ms[key] * Number(scale) : null;
  const line = `${b.median_ms} ms median`;
  if (process.argv.includes('--print') || budget === null) { report.info(b.name, `${line}${budget === null ? ' (no budget)' : ''}`); continue; }
  b.median_ms <= budget ? report.pass(b.name, `${line} <= ${budget} ms`) : report.fail(b.name, `${line} > budget ${budget} ms`);
  const exp = budgets.checksums?.[key];
  if (exp !== undefined && Number(scale) === 1) {
    b.checksum === exp ? report.pass(`${b.name} [result unchanged]`, `checksum ${b.checksum}`) : report.fail(`${b.name} [RESULT CHANGED]`, `checksum ${b.checksum} != expected ${exp} - business logic differs!`);
  }
}
report.finish();
