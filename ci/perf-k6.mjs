// PERF-2 k6 latency-budget gate (perf/k6/smoke.js) against the CLONE stack.
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, createReport, runTool, reportDir, assertSafeTarget, baseUrl } from './lib/tool.mjs';

const id = 'perf-k6';
const report = createReport(id);
const out = reportDir(id);
const target = baseUrl();
assertSafeTarget(target);

let token = process.env.ACCESS_TOKEN || '';
if (!token && process.env.PERF_AUTOMINT === '1') {
  const r = spawnSync('node', [path.join(ROOT, 'perf/tools/mint-session.mjs'), '--user-id', '9000', '--username', 'k6-admin', '--role', 'admin'], { encoding: 'utf8' });
  try { token = JSON.parse(r.stdout).token; } catch { /* fall through */ }
}
if (!token) { report.skip('k6 run', 'no ACCESS_TOKEN', 'set ACCESS_TOKEN or PERF_AUTOMINT=1'); report.finish(); }

const toolArgs = ['run', '-e', `BASE_URL=${target}`, '-e', `ACCESS_TOKEN=${token}`, '--summary-export', path.join(out, 'k6-summary.json'), path.join(ROOT, 'perf/k6/smoke.js')];
runTool(report, {
  name: 'k6 latency budgets (p95 < 1.2s, errors < 1%)',
  bin: 'k6',
  args: toolArgs,
  docker: ['run', '--rm', '--add-host=host.docker.internal:host-gateway', '-v', `${path.join(ROOT, 'perf/k6')}:/scripts:ro`, '-v', `${out}:/out`,
    '-e', `BASE_URL=${target.replace('127.0.0.1', 'host.docker.internal').replace('localhost', 'host.docker.internal')}`,
    '-e', `ACCESS_TOKEN=${token}`, 'grafana/k6:0.55.0', 'run', '--summary-export', '/out/k6-summary.json', '/scripts/smoke.js'],
  install: 'winget install k6   (or Docker Desktop)',
});
report.finish();
