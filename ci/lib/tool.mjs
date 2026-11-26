// ci/lib/tool.mjs - shared helpers for every ci/*.mjs check.
//
// Principle: a workflow is a thin wrapper around `node ci/<id>.mjs`, so GitHub Actions and
// `ci/run-local.ps1 <id>` execute the identical code. A missing tool is reported as SKIPPED with the
// exact install command (never silently "passed"); set CI_STRICT=1 (GitHub does) to make SKIPPED fail.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const STRICT = process.env.CI_STRICT === '1';

export function reportDir(id) {
  const d = path.join(ROOT, 'reports', id);
  fs.mkdirSync(d, { recursive: true });
  return d;
}

export function has(bin) {
  const probe = process.platform === 'win32' ? 'where' : 'which';
  return spawnSync(probe, [bin], { stdio: 'ignore' }).status === 0;
}

export function run(bin, args, opts = {}) {
  console.log(`\n$ ${bin} ${args.join(' ')}`);
  const r = spawnSync(bin, args, { stdio: 'inherit', cwd: ROOT, ...opts });
  return r.status === null ? 1 : r.status;
}

export function capture(bin, args, opts = {}) {
  const r = spawnSync(bin, args, { encoding: 'utf8', cwd: ROOT, maxBuffer: 256 * 1024 * 1024, ...opts });
  return { status: r.status ?? 1, stdout: r.stdout || '', stderr: r.stderr || '' };
}

// Results collector -> table + exit code
export function createReport(id) {
  const rows = [];
  return {
    pass: (name, note = '') => rows.push({ name, status: 'PASS', note }),
    fail: (name, note = '') => rows.push({ name, status: 'FAIL', note }),
    skip: (name, why, install) => rows.push({ name, status: 'SKIPPED', note: `${why}${install ? `  ->  install: ${install}` : ''}` }),
    info: (name, note) => rows.push({ name, status: 'INFO', note }),
    finish() {
      console.log(`\n=== ${id} ===`);
      for (const r of rows) console.log(`${r.status.padEnd(8)} ${r.name}${r.note ? `  -  ${r.note}` : ''}`);
      fs.writeFileSync(path.join(reportDir(id), 'summary.json'), JSON.stringify({ id, at: new Date().toISOString(), rows }, null, 2));
      const failed = rows.some((r) => r.status === 'FAIL');
      const skipped = rows.some((r) => r.status === 'SKIPPED');
      if (failed || (STRICT && skipped)) {
        console.log(failed ? '\nRESULT: FAIL' : '\nRESULT: FAIL (CI_STRICT=1 and a tool was skipped)');
        process.exit(1);
      }
      console.log(skipped ? '\nRESULT: PASS (with skipped tools - not a full run)' : '\nRESULT: PASS');
      process.exit(0);
    },
  };
}

// Run a native tool if present, else the docker image, else SKIP.
export function runTool(report, { name, bin, args, docker, install }) {
  if (has(bin)) {
    const code = run(bin, args);
    return code === 0 ? report.pass(name) : report.fail(name, `exit ${code}`);
  }
  if (docker && has('docker')) {
    const code = run('docker', docker);
    return code === 0 ? report.pass(name, 'via docker') : report.fail(name, `docker exit ${code}`);
  }
  return report.skip(name, `${bin} not found${docker ? ' and docker unavailable' : ''}`, install);
}

// SAFETY: active scanners / load generators must never be pointed at production.
const PROTECTED = fs.existsSync(path.join(ROOT, 'ci/baselines/protected-hosts.txt'))
  ? fs.readFileSync(path.join(ROOT, 'ci/baselines/protected-hosts.txt'), 'utf8')
    .split(/\r?\n/).map((l) => l.trim().toLowerCase()).filter((l) => l && !l.startsWith('#'))
  : [];

export function assertSafeTarget(baseUrl) {
  const u = new URL(baseUrl);
  const hostPort = u.host.toLowerCase();
  const host = u.hostname.toLowerCase();
  if (PROTECTED.some((p) => hostPort === p || host === p || host.endsWith(`.${p}`))) {
    console.error(`REFUSING to target protected host "${u.host}" (listed in ci/baselines/protected-hosts.txt).`);
    process.exit(2);
  }
  const local = ['localhost', '127.0.0.1', '::1', 'host.docker.internal'].includes(host)
    || host.endsWith('.localhost') || host.endsWith('.test');
  if (!local && process.env.ALLOW_NON_LOCAL_TARGET !== '1') {
    console.error(`REFUSING to target non-local host "${u.host}". Active tests run against the clone stack on localhost. `
      + 'Set ALLOW_NON_LOCAL_TARGET=1 only for a dedicated, non-production test host.');
    process.exit(2);
  }
  return u;
}

export function baseUrl() {
  return process.env.BASE_URL || 'http://127.0.0.1:5050';
}
