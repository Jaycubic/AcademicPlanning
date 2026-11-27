#!/usr/bin/env node
'use strict';
// Provision the Program Change service. Idempotent; never prints a secret.
//   node ops/program-change/provision.cjs env [--db NAME] [--port N] [--out FILE] [--no-server] [--force]
//   node ops/program-change/provision.cjs db  [--db NAME] [--env FILE]
// `env`: writes the service .env (mode 600) with fresh keys + a dedicated DB role password, and appends the same
//        two keys and the service URL to server/.env if they are not there yet (existing values are never changed).
// `db` : applies the 20261121 migration if app.pc_request is missing, creates/updates the least-privilege role
//        `pc_service` and its grants, then verifies 9 tables. Uses the application's own DB credentials from
//        server/.env to do that (it needs rights to CREATE ROLE).
const fs = require('node:fs');
const path = require('node:path');
const { ROLE, newSecrets, serviceEnv, serverEnvAdditions, grantSql } = require('./lib.cjs');

const REPO = path.resolve(__dirname, '..', '..');
const SERVER_ENV = path.join(REPO, 'server', '.env');
const SERVICE_DIR = path.join(REPO, 'rust-program-change-service');
const args = process.argv.slice(3);
const flag = (n) => args.includes(`--${n}`);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };

function parseEnv(text) {
  const out = {};
  for (const l of text.split(/\r?\n/)) { const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(l); if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, ''); }
  return out;
}
const readEnv = (f) => (fs.existsSync(f) ? parseEnv(fs.readFileSync(f, 'utf8')) : {});
const write600 = (f, text) => { fs.writeFileSync(f, text, { mode: 0o600 }); fs.chmodSync(f, 0o600); };

function cmdEnv() {
  const srv = readEnv(SERVER_ENV);
  const out = opt('out', path.join(SERVICE_DIR, '.env'));
  const port = Number(opt('port', 8052));
  const db = { host: srv.DBP_HOST || '127.0.0.1', port: Number(srv.DBP_PORT || 5432), name: opt('db', srv.DBP_NAME) };
  if (fs.existsSync(out) && !flag('force')) { console.log(`${out} exists - kept (use --force to regenerate)`); return; }
  // Reuse the keys already in server/.env so both sides always match.
  const secrets = newSecrets();
  if (srv.PROGRAM_CHANGE_INTERNAL_KEY && srv.PROGRAM_CHANGE_STAFF_ASSERTION_KEY) {
    secrets.internalKey = srv.PROGRAM_CHANGE_INTERNAL_KEY; secrets.staffAssertionKey = srv.PROGRAM_CHANGE_STAFF_ASSERTION_KEY;
  }
  write600(out, serviceEnv({ db, secrets, port }));
  console.log(`wrote ${out} (mode 600)`);
  if (!flag('no-server') && !srv.PROGRAM_CHANGE_INTERNAL_KEY) {
    fs.appendFileSync(SERVER_ENV, serverEnvAdditions(secrets, port));
    fs.chmodSync(SERVER_ENV, 0o600);
    console.log('appended PROGRAM_CHANGE_SERVICE_URL / _INTERNAL_KEY / _STAFF_ASSERTION_KEY to server/.env');
  }
}

async function cmdDb() {
  const srv = readEnv(SERVER_ENV);
  const svc = readEnv(opt('env', path.join(SERVICE_DIR, '.env')));
  const m = /^postgresql:\/\/[^:]+:([^@]+)@/.exec(svc.PROGRAM_CHANGE_DATABASE_URL || '');
  if (!m) throw new Error('service .env has no PROGRAM_CHANGE_DATABASE_URL - run `env` first');
  const password = decodeURIComponent(m[1]);
  const { Client } = require(path.join(REPO, 'server', 'node_modules', 'pg'));
  const dbName = opt('db', srv.DBP_NAME);
  const c = new Client({ host: srv.DBP_HOST, port: srv.DBP_PORT, user: srv.DBP_USER, password: srv.DBP_PASSWORD, database: dbName });
  await c.connect();
  try {
    const have = (await c.query("SELECT to_regclass('app.pc_request') r")).rows[0].r;
    if (have) console.log('migration already applied');
    else {
      await c.query(fs.readFileSync(path.join(REPO, 'server', 'db', 'migrations', '20261121_program_change_portal.sql'), 'utf8'));
      console.log('migration applied');
    }
    const lit = (s) => `'${s.replace(/'/g, "''")}'`;
    const exists = (await c.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [ROLE])).rowCount > 0;
    await c.query(`${exists ? 'ALTER' : 'CREATE'} ROLE ${ROLE} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD ${lit(password)}`);
    await c.query(`GRANT CONNECT ON DATABASE ${JSON.stringify(dbName)} TO ${ROLE}`);
    await c.query(grantSql());
    const n = (await c.query("SELECT count(*)::int n FROM information_schema.tables WHERE table_schema='app' AND table_name LIKE 'pc\_%' ESCAPE '\'")).rows[0].n;
    console.log(`role ${ROLE} ${exists ? 'updated' : 'created'}; pc_ tables: ${n} (expected 9)`);
    if (n !== 9) process.exitCode = 1;
  } finally { await c.end(); }
}

const cmd = process.argv[2];
if (cmd === 'env') cmdEnv();
else if (cmd === 'db') cmdDb().catch((e) => { console.error('FAILED:', e.message); process.exit(1); });
else { console.log(require('node:fs').readFileSync(__filename, 'utf8').split('\n').slice(2, 11).join('\n')); process.exit(2); }
