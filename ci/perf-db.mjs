// PERF-4 Database query-plan regression gate against the CLONE database.
//   * every query in perf/db/explain-suite.json runs as EXPLAIN (ANALYZE, BUFFERS) inside a READ ONLY transaction
//   * fails if a forbidden table is sequentially scanned or the execution time exceeds the budget
//   * informational: tables with the most sequential tuple reads, dead-tuple bloat, unused big indexes
// Connection: server/.env.perf (DBP_HOST/PORT/NAME/USER/PASSWORD). REFUSES any database whose name does not end in "_perf".
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT, createReport, reportDir } from './lib/tool.mjs';

const id = 'perf-db';
const report = createReport(id);
const out = reportDir(id);
const require = createRequire(path.join(ROOT, 'server', 'package.json'));
const envFile = path.join(ROOT, 'server', '.env.perf');
if (!fs.existsSync(envFile)) { report.skip('db explain suite', 'server/.env.perf not found', 'copy perf/env/.env.perf.example to server/.env.perf and fill in the clone credentials'); report.finish(); }
require('dotenv').config({ path: envFile });

const db = process.env.DBP_NAME || '';
if (!/_perf$/.test(db)) { console.error(`REFUSING: DBP_NAME="${db}" is not a *_perf clone database.`); process.exit(2); }
const { Client } = require('pg');
const client = new Client({ host: process.env.DBP_HOST, port: Number(process.env.DBP_PORT || 5432), database: db, user: process.env.DBP_USER, password: process.env.DBP_PASSWORD, statement_timeout: 60000 });

try { await client.connect(); } catch (e) { report.fail('connect', e.message); report.finish(); }

const suite = JSON.parse(fs.readFileSync(path.join(ROOT, 'perf/db/explain-suite.json'), 'utf8'));
const samples = {};
for (const [k, sql] of Object.entries(suite.samples)) {
  const r = await client.query(sql);
  samples[k] = r.rows[0] || null;
}
function seqScans(node, acc = []) {
  if (node['Node Type'] === 'Seq Scan') acc.push(node['Relation Name']);
  for (const c of node.Plans || []) seqScans(c, acc);
  return acc;
}

const detail = [];
for (const q of suite.queries) {
  const [src] = q.params[0].split('.');
  if (!samples[src]) { report.skip(q.name, `no sample rows for "${src}" (clone empty?)`); continue; }
  const params = q.params.map((p) => { const [s, col] = p.split('.'); return samples[s][col]; });
  try {
    await client.query('BEGIN READ ONLY');
    const res = await client.query(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${q.sql}`, params);
    await client.query('ROLLBACK');
    const plan = res.rows[0]['QUERY PLAN'][0];
    const ms = plan['Execution Time'];
    const seq = seqScans(plan.Plan);
    const badSeq = (q.forbidSeqScan || []).filter((t) => seq.includes(t));
    detail.push({ name: q.name, ms, seq, plan: plan.Plan['Node Type'] });
    if (badSeq.length) report.fail(q.name, `sequential scan on ${badSeq.join(', ')} (${ms.toFixed(1)} ms) - missing/unused index`);
    else if (ms > q.maxMs) report.fail(q.name, `${ms.toFixed(1)} ms > budget ${q.maxMs} ms`);
    else report.pass(q.name, `${ms.toFixed(1)} ms <= ${q.maxMs} ms, ${plan.Plan['Node Type']}`);
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    report.fail(q.name, e.message);
  }
}
fs.writeFileSync(path.join(out, 'explain.json'), JSON.stringify(detail, null, 2));

// informational health
const seq = await client.query(`SELECT relname, seq_scan, seq_tup_read, n_live_tup FROM pg_stat_user_tables WHERE seq_scan > 100 AND n_live_tup > 2000 ORDER BY seq_tup_read DESC LIMIT 5`);
for (const r of seq.rows) report.info(`seq-scan heavy: ${r.relname}`, `${r.seq_scan} scans, ${Number(r.seq_tup_read).toLocaleString()} tuples read, ${r.n_live_tup} rows`);
const dead = await client.query(`SELECT relname, n_dead_tup FROM pg_stat_user_tables WHERE n_dead_tup > 5000 ORDER BY n_dead_tup DESC LIMIT 3`);
for (const r of dead.rows) report.info(`dead tuples: ${r.relname}`, `${r.n_dead_tup} (consider VACUUM / autovacuum tuning)`);
await client.end();
report.finish();
