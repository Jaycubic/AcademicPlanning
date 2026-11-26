// perf/tools/start-stack.mjs - start the Express API against the CLONE databases and wait until it answers.
//   node perf/tools/start-stack.mjs            start (idempotent: reuses a running stack)
//   node perf/tools/stop-stack.mjs             stop
//
// SAFETY (all enforced before anything starts):
//   * server/.env.perf must exist and say PERF_STACK=1
//   * the Postgres database name must end in _perf, the MySQL one too
//   * Postgres / MySQL / Redis hosts must be local (use an SSH tunnel for a remote clone)
//   * the child runs with cwd=perf/ so server/.env (production) is NEVER read; only .env.perf values are passed
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(path.join(ROOT, 'server', 'package.json'));
const envFile = path.join(ROOT, 'server', '.env.perf');
const die = (m) => { console.error(`start-stack: ${m}`); process.exit(2); };

if (!fs.existsSync(envFile)) die('server/.env.perf not found (copy perf/env/.env.perf.example and fill in the clone credentials)');
const parsed = require('dotenv').parse(fs.readFileSync(envFile));
if (parsed.PERF_STACK !== '1') die('PERF_STACK=1 missing in server/.env.perf');
if (!/_perf$/.test(parsed.DBP_NAME || '')) die(`DBP_NAME="${parsed.DBP_NAME}" must end in _perf`);
if (parsed.DB_NAME && !/_perf$/.test(parsed.DB_NAME)) die(`DB_NAME="${parsed.DB_NAME}" (MySQL) must end in _perf`);
const local = (h) => !h || ['127.0.0.1', 'localhost', '::1'].includes(h);
for (const k of ['DBP_HOST', 'DB_HOST', 'REDIS_HOST']) if (!local(parsed[k])) die(`${k}=${parsed[k]} is not local (tunnel remote services to 127.0.0.1)`);
for (const k of ['JWT_SECRET', 'TOKEN_ENCRYPTION_KEY', 'METRICS_TOKEN']) if (!parsed[k]) die(`${k} is empty in server/.env.perf (generate fresh random values; never reuse production secrets)`);

const port = parsed.PORT || '5050';
const base = `http://127.0.0.1:${port}`;
const alive = async () => { try { const r = await fetch(`${base}/api/maintenance/status`, { signal: AbortSignal.timeout(2000) }); return r.status === 200; } catch { return false; } };
if (await alive()) { console.log(`stack already running at ${base}`); process.exit(0); }

const logDir = path.join(ROOT, 'reports', 'stack'); fs.mkdirSync(logDir, { recursive: true });
const out = fs.openSync(path.join(logDir, 'server.log'), 'a');
const child = spawn(process.execPath, [path.join(ROOT, 'server', 'app.js')], {
  cwd: path.join(ROOT, 'perf'),
  env: { ...process.env, ...parsed, NODE_ENV: parsed.NODE_ENV || 'production' },
  detached: true, stdio: ['ignore', out, out],
});
child.unref();
fs.writeFileSync(path.join(logDir, 'server.pid'), String(child.pid));

for (let i = 0; i < 90; i++) {
  if (await alive()) { console.log(`stack up at ${base} (pid ${child.pid}); log: reports/stack/server.log`); process.exit(0); }
  await new Promise((r) => setTimeout(r, 1000));
}
console.error('start-stack: API did not become healthy within 90 s - see reports/stack/server.log');
process.exit(1);
