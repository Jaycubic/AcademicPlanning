#!/usr/bin/env node
// Clone the MySQL database the API uses (DB_NAME, normally `studenttracking`) into a test copy.
// Run from the server/ directory so dotenv picks up the app's own credentials; nothing is printed.
//   node ../perf/server/clone-mysql.cjs studenttracking2
// Refuses any target that is the source or does not look like a test copy.
require('dotenv').config();
const { spawn } = require('child_process');

const source = process.env.DB_NAME || 'studenttracking';
const target = process.argv[2];
if (!target || target === source || !/(2|_perf|_stress)$/.test(target) || !/^[A-Za-z0-9_]+$/.test(target)) {
  console.error(`refusing target "${target}": must differ from ${source} and end in 2, _perf or _stress`);
  process.exit(2);
}
// Credentials go through a private option file (MYSQL_PWD is ignored by current MySQL clients).
const fs = require('fs'), os = require('os'), path = require('path');
const env = process.env;
const pw = process.env.DB_PASSWORD || process.env.DB_PASS || '';
const cnf = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'acpmy-')), 'my.cnf');
fs.writeFileSync(cnf, `[client]\npassword="${pw.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"\n`, { mode: 0o600 });
process.on('exit', () => { try { fs.rmSync(path.dirname(cnf), { recursive: true, force: true }); } catch {} });
const common = [`--defaults-extra-file=${cnf}`, '--protocol=TCP', '-h', process.env.DB_HOST || 'localhost', '-P', String(process.env.DB_PORT || 3306), '-u', process.env.DB_USER || 'root'];

function run(cmd, args, opts = {}) {
  return spawn(cmd, args, { env, stdio: opts.stdio || ['ignore', 'inherit', 'inherit'] });
}
function done(p) {
  return new Promise((res, rej) => p.on('close', (c) => (c === 0 ? res() : rej(new Error(`${p.spawnargs[0]} exit ${c}`)))));
}

(async () => {
  await done(run('mysql', [...common, '-e', `DROP DATABASE IF EXISTS \`${target}\`; CREATE DATABASE \`${target}\` CHARACTER SET utf8mb4`]));
  const dump = run('nice', ['-n', '15', 'mysqldump', ...common, '--single-transaction', '--quick', '--triggers', '--no-tablespaces', source], { stdio: ['ignore', 'pipe', 'inherit'] });
  const load = run('mysql', [...common, target], { stdio: ['pipe', 'inherit', 'inherit'] });
  dump.stdout.pipe(load.stdin);
  await Promise.all([done(dump), done(load)]);
  console.log(`cloned ${source} -> ${target}`);
})().catch((e) => { console.error(e.message); process.exit(1); });
