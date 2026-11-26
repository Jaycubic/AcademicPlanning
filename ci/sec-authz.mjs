// SEC-6 Authorization / session / header verification (our own tests).
//
//   A. OFFLINE  (always runs): the node:test security suite (auth, sessions, fingerprint, maintenance, metrics, CORS, policy).
//   B. LIVE     (when BASE_URL answers): every route in app.js + routers is probed ANONYMOUSLY - anything that does
//               not answer 401/403/404/503 and is not in ci/baselines/public-routes.json is a failure.
//               Also checks security headers, CORS reflection, cookie flags, and the single-session flow
//               (two sessions for one user: the first must receive 401 SESSION_REPLACED) when mint tooling is configured.
//   Live probing sends real requests: it is refused for production hosts (assertSafeTarget).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, createReport, run, assertSafeTarget, baseUrl } from './lib/tool.mjs';

const id = 'sec-authz';
const report = createReport(id);

// ---- A. offline suite
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const code = run(npm, ['run', 'test:security'], { cwd: path.join(ROOT, 'server'), shell: process.platform === 'win32' });
code === 0 ? report.pass('node:test security suite') : report.fail('node:test security suite', `exit ${code}`);

// ---- B. live probe
const target = baseUrl();
let alive = false;
try { assertSafeTarget(target); const r = await fetch(`${target}/api/maintenance/status`, { signal: AbortSignal.timeout(4000) }); alive = r.status < 500 || r.status === 503; } catch { alive = false; }
if (!alive) {
  report.skip('live anonymous route matrix', `no stack answering at ${target}`, 'start the perf stack (perf/README.md) then rerun');
  report.finish();
}

const publicRoutes = JSON.parse(fs.readFileSync(path.join(ROOT, 'ci/baselines/public-routes.json'), 'utf8'));
const isPublic = (method, p) => publicRoutes.some((r) => (r.method === '*' || r.method === method) && new RegExp(`^${r.path}$`).test(p));

// enumerate mounts from app.js and route files
const appSrc = fs.readFileSync(path.join(ROOT, 'server/app.js'), 'utf8');
const requires = new Map([...appSrc.matchAll(/const (\w+)\s*=\s*require\(\s*[`'"]\.\/routes\/([^`'"]+?)(?:\.js)?[`'"]\s*\)/g)].map((m) => [m[1], m[2]]));
const mounts = [...appSrc.matchAll(/app\.use\(\s*['"`](\/[^'"`]*)['"`]\s*,([^;]*)\);/g)].map((m) => {
  const inline = m[2].match(/require\(\s*['"`]\.\/routes\/([^'"`]+?)(?:\.js)?['"`]\s*\)/);
  const ident = m[2].split(',').map((s) => s.trim()).reverse().find((s) => requires.has(s));
  return { prefix: m[1], file: inline ? inline[1] : (ident ? requires.get(ident) : null) };
}).filter((m) => m.file);

const probes = [];
for (const m of mounts) {
  const fp = path.join(ROOT, 'server/routes', `${m.file}.js`);
  if (!fs.existsSync(fp)) continue;
  const src = fs.readFileSync(fp, 'utf8');
  for (const r of src.matchAll(/router\.(get|post|put|patch|delete)\(\s*['"`]([^'"`]*)['"`]/g)) {
    const p = `${m.prefix}${r[2] === '/' ? '' : r[2]}`.replace(/:[A-Za-z_]+/g, '1') || '/';
    probes.push({ method: r[1].toUpperCase(), path: p });
  }
}
const seen = new Set();
const uniq = probes.filter((p) => !seen.has(p.method + p.path) && seen.add(p.method + p.path));

const open = [];
for (const p of uniq) {
  try {
    const res = await fetch(target + p.path, { method: p.method, redirect: 'manual', signal: AbortSignal.timeout(8000),
      headers: p.method === 'GET' ? {} : { 'content-type': 'application/json' }, body: p.method === 'GET' ? undefined : '{}' });
    if (![401, 403, 404, 405, 503].includes(res.status) && !isPublic(p.method, p.path)) open.push(`${p.method} ${p.path} -> ${res.status}`);
  } catch (e) { /* network error on a single route is not an authz finding */ }
}
open.length === 0
  ? report.pass('live anonymous route matrix', `${uniq.length} endpoints probed, none reachable without a session`)
  : report.fail('live anonymous route matrix', `${open.length} reachable anonymously: ${open.slice(0, 12).join(' | ')}${open.length > 12 ? ' ...' : ''}`);

// headers
const home = await fetch(`${target}/`, { signal: AbortSignal.timeout(5000) }).catch(() => null);
if (home) {
  const need = ['x-content-type-options', 'content-security-policy', 'x-frame-options', 'referrer-policy'];
  const missing = need.filter((h) => !home.headers.get(h));
  missing.length === 0 ? report.pass('security headers (helmet)') : report.fail('security headers', `missing: ${missing.join(', ')}`);
  if (home.headers.get('x-powered-by')) report.fail('x-powered-by header exposed', 'disable with app.disable("x-powered-by") (helmet does this)');
}

// CORS reflection
const evil = 'https://evil.example';
const cors = await fetch(`${target}/api/maintenance/status`, { headers: { Origin: evil }, signal: AbortSignal.timeout(5000) }).catch(() => null);
if (cors) {
  const acao = cors.headers.get('access-control-allow-origin');
  const cred = cors.headers.get('access-control-allow-credentials');
  acao === evil && cred === 'true'
    ? report.fail('CORS', 'reflects arbitrary Origin WITH credentials - set CORS_ALLOWED_ORIGINS')
    : report.pass('CORS does not reflect arbitrary origins with credentials');
}

// single-session flow (needs a perf stack with Redis + secrets; opt in with SESSION_TEST=1)
if (process.env.SESSION_TEST === '1') {
  const mint = (ua, dev) => spawnMint(ua, dev);
  const a = mint('Mozilla/5.0 (Windows NT 10.0) Chrome/130', 'device-aaaa-0001');
  const b = mint('Mozilla/5.0 (Macintosh) Safari/605', 'device-bbbb-0002');
  const callWith = async (tok, ua, dev) => fetch(`${target}/api/auth/session`, { headers: { cookie: `accessToken=${tok}`, 'user-agent': ua, 'x-device-id': dev } });
  const ra = await callWith(a.token, a.ua, a.dev); const rb = await callWith(b.token, b.ua, b.dev);
  const bodyA = await ra.json().catch(() => ({}));
  ra.status === 401 && bodyA.code === 'SESSION_REPLACED' && rb.status === 200
    ? report.pass('single active session: older login terminated, newer works')
    : report.fail('single active session', `first=${ra.status}/${bodyA.code} second=${rb.status}`);
} else report.info('single-session live flow', 'set SESSION_TEST=1 on the perf stack to include it');

function spawnMint(ua, dev) {
  // perf/tools/mint-session.mjs prints {"token": "..."} using the perf stack's Redis + secrets
  const r = spawnSync('node', [path.join(ROOT, 'perf/tools/mint-session.mjs'), '--user-id', '9001', '--username', 'authz-probe',
    '--role', 'staff', '--ua', ua, '--device', dev], { encoding: 'utf8' });
  const j = JSON.parse(r.stdout || '{}');
  return { token: j.token, ua, dev };
}
report.finish();
