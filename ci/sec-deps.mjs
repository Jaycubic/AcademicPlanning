// SEC-2 Dependency vulnerabilities: npm audit (gated against an accepted-risk baseline), cargo audit, OSV-Scanner.
// New high/critical advisories fail the run; advisories listed in ci/baselines/npm-audit-accepted.json pass
// (each entry needs a reason + review date - see that file).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, createReport, capture, runTool, has, run, reportDir } from './lib/tool.mjs';

const id = 'sec-deps';
const report = createReport(id);
const out = reportDir(id);
const baselinePath = path.join(ROOT, 'ci/baselines/npm-audit-accepted.json');
const accepted = fs.existsSync(baselinePath) ? JSON.parse(fs.readFileSync(baselinePath, 'utf8')) : {};

for (const [label, dir] of [['server', 'server'], ['frontend', 'Code']]) {
  if (!has('npm')) { report.skip(`npm audit ${label}`, 'npm not found'); continue; }
  const r = capture(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['audit', '--omit=dev', '--json'], { cwd: path.join(ROOT, dir), shell: process.platform === 'win32' });
  let data;
  try { data = JSON.parse(r.stdout); } catch { report.fail(`npm audit ${label}`, 'could not parse npm audit output (offline?)'); continue; }
  fs.writeFileSync(path.join(out, `npm-audit-${label}.json`), JSON.stringify(data, null, 2));
  const allow = new Set((accepted[label] || []).map((e) => e.package));
  const bad = Object.values(data.vulnerabilities || {})
    .filter((v) => ['high', 'critical'].includes(v.severity) && !allow.has(v.name));
  const m = data.metadata?.vulnerabilities || {};
  const summary = `critical ${m.critical ?? 0}, high ${m.high ?? 0}, moderate ${m.moderate ?? 0}`;
  bad.length === 0
    ? report.pass(`npm audit ${label}`, `${summary} (high/critical all within accepted baseline)`)
    : report.fail(`npm audit ${label}`, `${bad.length} NEW high/critical: ${bad.map((v) => `${v.name}[${v.severity}]`).join(', ')}`);
}

// Every package the server require()s must be declared, or a clean `npm ci` deploy crashes at boot.
{
  const r = capture(process.execPath, [path.join(ROOT, 'ci/check-undeclared-deps.mjs'), path.join(ROOT, 'server')]);
  r.status === 0
    ? report.pass('declared dependencies (server)', r.stdout.trim())
    : report.fail('declared dependencies (server)', r.stdout.trim().split('\n').join('; '));
}

const rustDirs = fs.readdirSync(ROOT).filter((d) => d.startsWith('rust-') && fs.existsSync(path.join(ROOT, d, 'Cargo.lock')));
if (!has('cargo-audit')) {
  report.skip('cargo audit', 'cargo-audit not found', 'cargo install cargo-audit --locked');
} else {
  for (const d of rustDirs) {
    const code = run('cargo', ['audit', '--file', path.join(d, 'Cargo.lock'), '--deny', 'warnings']);
    code === 0 ? report.pass(`cargo audit ${d}`) : report.fail(`cargo audit ${d}`, `exit ${code}`);
  }
  if (rustDirs.length === 0) report.info('cargo audit', 'no Cargo.lock files committed - commit them so audits are reproducible');
}

runTool(report, {
  name: 'osv-scanner (all lockfiles)',
  bin: 'osv-scanner',
  args: ['scan', '--recursive', '--format', 'table', ROOT],
  docker: ['run', '--rm', '-v', `${ROOT}:/src`, 'ghcr.io/google/osv-scanner', 'scan', '--recursive', '/src'],
  install: 'winget install Google.OSVScanner   (or docker)',
});
report.finish();
