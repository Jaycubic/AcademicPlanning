// SEC-4 Dynamic testing with OWASP ZAP against the CLONE stack only.
//   baseline  : passive scan of the SPA + API, fast, safe (default)
//   full      : spider + active attack scan (ZAP_MODE=full) - only against the perf/clone stack
// Authenticated scanning: mint a session first (perf/tools/mint-session.mjs) and export ACCESS_TOKEN.
// The target is validated by assertSafeTarget() - production hosts are refused.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, createReport, runTool, reportDir, assertSafeTarget, baseUrl } from './lib/tool.mjs';

const id = 'sec-zap';
const report = createReport(id);
const out = reportDir(id);
const target = baseUrl();
const u = assertSafeTarget(target);
const inDocker = (url) => url.replace('127.0.0.1', 'host.docker.internal').replace('localhost', 'host.docker.internal');
const mode = process.env.ZAP_MODE || 'baseline';
const token = process.env.ACCESS_TOKEN || '';

const common = ['-v', `${out}:/zap/wrk:rw`, '-v', `${path.join(ROOT, 'ci/zap')}:/zap/cfg:ro`, '--add-host=host.docker.internal:host-gateway'];

if (mode === 'baseline') {
  runTool(report, {
    name: 'zap-baseline (passive)',
    bin: 'zap-baseline.py',
    args: ['-t', target, '-c', path.join(ROOT, 'ci/zap/rules.tsv'), '-r', path.join(out, 'zap-baseline.html'), '-J', path.join(out, 'zap-baseline.json'), '-I'],
    docker: ['run', '--rm', ...common, 'ghcr.io/zaproxy/zaproxy:stable', 'zap-baseline.py', '-t', inDocker(target), '-c', '/zap/cfg/rules.tsv',
      '-r', 'zap-baseline.html', '-J', 'zap-baseline.json'],
    install: 'Install Docker Desktop (ZAP runs as ghcr.io/zaproxy/zaproxy:stable)',
  });
} else {
  const plan = fs.readFileSync(path.join(ROOT, 'ci/zap/automation.yaml'), 'utf8')
    .replaceAll('__TARGET__', inDocker(target)).replaceAll('__TOKEN__', token);
  fs.writeFileSync(path.join(out, 'automation.run.yaml'), plan);
  runTool(report, {
    name: 'zap automation (spider + active scan)',
    bin: 'zap.sh',
    args: ['-cmd', '-autorun', path.join(out, 'automation.run.yaml')],
    docker: ['run', '--rm', ...common, 'ghcr.io/zaproxy/zaproxy:stable', 'zap.sh', '-cmd', '-autorun', '/zap/wrk/automation.run.yaml'],
    install: 'Install Docker Desktop (ZAP runs as ghcr.io/zaproxy/zaproxy:stable)',
  });
}
console.log(`target: ${u.origin}  mode: ${mode}  authenticated: ${token ? 'yes' : 'no'}`);
report.finish();
