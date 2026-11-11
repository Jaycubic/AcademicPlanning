#!/usr/bin/env node
/**
 * Read-only PostgreSQL connectivity check + ad-hoc query runner.
 *
 * Reads connection settings from server/.env (git-ignored):
 *   DBP_HOST, DBP_PORT, DBP_NAME, DBP_USER, DBP_PASSWORD   (same names the app uses)
 *   DBP_URL=postgresql://user:pass@host:5432/dbname   optional; if set it overrides the five values above
 *   DBP_SSL=true            optional, enables TLS (rejectUnauthorized=false unless DBP_SSL_STRICT=true)
 *
 * Usage (from the server/ folder):
 *   node scripts/dbCheck.js                         # connect + health report
 *   node scripts/dbCheck.js --sql "SELECT ..."      # run one read-only query
 *   node scripts/dbCheck.js --file query.sql        # run a read-only query from a file
 *   node scripts/dbCheck.js --max-rows 50           # cap printed rows (default 100)
 *
 * Safety: every statement runs inside `BEGIN READ ONLY` and is rolled back, so INSERT/UPDATE/
 * DELETE/DDL are rejected by PostgreSQL itself. The password is never printed.
 */
const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });
const { Client } = require('pg');

function arg(name) {
  const i = process.argv.indexOf(name);
  return i !== -1 ? process.argv[i + 1] : undefined;
}

const cfg = {
  host: process.env.DBP_HOST || '127.0.0.1',
  port: parseInt(process.env.DBP_PORT || '5432', 10),
  database: process.env.DBP_NAME || 'academicplanning',
  user: process.env.DBP_USER || 'postgres',
  password: process.env.DBP_PASSWORD || '',
  connectionTimeoutMillis: 10000,
  statement_timeout: 30000,
};
if (process.env.DBP_URL) {
  const u = new URL(process.env.DBP_URL);
  cfg.host = u.hostname;
  cfg.port = parseInt(u.port || '5432', 10);
  cfg.database = decodeURIComponent(u.pathname.replace(/^\//, ''));
  cfg.user = decodeURIComponent(u.username);
  cfg.password = decodeURIComponent(u.password);
}
if (process.env.DBP_SSL === 'true') {
  cfg.ssl = { rejectUnauthorized: process.env.DBP_SSL_STRICT === 'true' };
}

const maxRows = parseInt(arg('--max-rows') || '100', 10);

async function runReadOnly(client, sql) {
  await client.query('BEGIN READ ONLY');
  try {
    return await client.query(sql);
  } finally {
    await client.query('ROLLBACK');
  }
}

function show(title, res) {
  console.log(`\n== ${title} ==`);
  if (!res.rows.length) return console.log('(no rows)');
  console.table(res.rows.slice(0, maxRows));
  if (res.rows.length > maxRows) console.log(`... ${res.rows.length - maxRows} more rows not shown`);
}

async function main() {
  console.log(`Connecting to ${cfg.user}@${cfg.host}:${cfg.port}/${cfg.database} (password ${cfg.password ? 'set' : 'EMPTY'}) ...`);
  const client = new Client(cfg);
  await client.connect();
  console.log('Connected.');

  try {
    const sql = arg('--sql') || (arg('--file') && fs.readFileSync(arg('--file'), 'utf8'));
    if (sql) {
      show('Query result', await runReadOnly(client, sql));
      return;
    }

    show('Server', await runReadOnly(client,
      `SELECT current_database() AS db, current_user AS "user", version() AS version`));

    show('Planning tables present', await runReadOnly(client,
      `SELECT table_name FROM information_schema.tables
        WHERE table_schema = 'app'
          AND table_name IN ('plan_cycle','plan_allocation','plan_course_decision','plan_capacity_review')
        ORDER BY table_name`));

    // Migration 011 check: are the Core/Elective split columns on the headcount view?
    const cols = await runReadOnly(client,
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'app' AND table_name = 'v_plan_course_headcount'
          AND column_name IN ('core_headcount','elective_headcount','has_core','has_elective')`);
    console.log(`\n== Migration 011 (headcount view split) ==\n${cols.rows.length === 4 ? 'APPLIED' : 'NOT APPLIED'} (${cols.rows.length}/4 columns found)`);

    show('Planning cycles', await runReadOnly(client,
      `SELECT id, academic_year, status FROM app.plan_cycle ORDER BY id DESC LIMIT 10`));
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(`\nFAILED: ${err.code ? `[${err.code}] ` : ''}${err.message}`);
  process.exit(1);
});
