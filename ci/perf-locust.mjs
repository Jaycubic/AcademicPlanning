// PERF-1 Load test with Locust against the CLONE stack. Fails on the p95 / error-rate thresholds in locustfile.py.
//   env: BASE_URL (default http://127.0.0.1:5050)   USERS (default 50)   SPAWN_RATE (5)   RUN_TIME (3m)
//        ACCESS_TOKEN (or auto-minted via perf/tools/mint-session.mjs when PERF_AUTOMINT=1)
//        LOCUST_PROFILE=stress  -> USERS=500 SPAWN_RATE=25 RUN_TIME=10m
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, createReport, runTool, reportDir, assertSafeTarget, baseUrl } from './lib/tool.mjs';

const id = 'perf-locust';
const report = createReport(id);
const out = reportDir(id);
const target = baseUrl();
assertSafeTarget(target);

const stress = process.env.LOCUST_PROFILE === 'stress';
const users = process.env.USERS || (stress ? '500' : '50');
const rate = process.env.SPAWN_RATE || (stress ? '25' : '5');
const time = process.env.RUN_TIME || (stress ? '10m' : '3m');

let token = process.env.ACCESS_TOKEN || '';
if (!token && process.env.PERF_AUTOMINT === '1') {
  const r = spawnSync('node', [path.join(ROOT, 'perf/tools/mint-session.mjs'), '--user-id', '9000', '--username', 'locust-admin', '--role', 'admin'], { encoding: 'utf8' });
  try { token = JSON.parse(r.stdout).token; } catch { /* fall through */ }
}
if (!token) {
  report.skip('locust run', 'no ACCESS_TOKEN', 'node perf/tools/mint-session.mjs ...  then set ACCESS_TOKEN (or PERF_AUTOMINT=1)');
  report.finish();
}
process.env.ACCESS_TOKEN = token;

const args = ['-f', path.join(ROOT, 'perf/locust/locustfile.py'), '--headless', '--host', target, '-u', users, '-r', rate, '-t', time,
  '--csv', path.join(out, 'locust'), '--html', path.join(out, 'locust.html'), '--only-summary'];
runTool(report, {
  name: `locust ${users} users / ${time} (${stress ? 'stress' : 'standard'} profile)`,
  bin: 'locust',
  args,
  docker: ['run', '--rm', '--add-host=host.docker.internal:host-gateway', '-e', `ACCESS_TOKEN=${token}`, '-v', `${ROOT}/perf/locust:/mnt/locust`, '-v', `${out}:/out`,
    'locustio/locust:2.32.4', '-f', '/mnt/locust/locustfile.py', '--headless', '--host', target.replace('127.0.0.1', 'host.docker.internal').replace('localhost', 'host.docker.internal'),
    '-u', users, '-r', rate, '-t', time, '--csv', '/out/locust', '--html', '/out/locust.html', '--only-summary'],
  install: 'pip install -r perf/locust/requirements.txt   (or Docker Desktop)',
});
report.finish();
