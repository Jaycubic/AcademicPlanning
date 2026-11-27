#!/usr/bin/env node
'use strict';
// Acceptance run of docs/superpowers/specs/2026-11-21-program-change-portal-agent-guide.md section 13.3 against a
// service instance that points at a NON-PRODUCTION database (it seeds pools, a policy, a window and a session).
//   node ops/program-change/acceptance.cjs --env ~/pc-clone.env --db academicplanning2
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const REPO = path.resolve(__dirname, '..', '..');
const req = (m) => require(path.join(REPO, 'server', 'node_modules', m));
const jwt = req('jsonwebtoken');
const { Client } = req('pg');
const opt = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : d; };
const parse = (f) => Object.fromEntries(fs.readFileSync(f, 'utf8').split('\n')
  .filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));

const svc = parse(opt('env'));
const srv = parse(path.join(REPO, 'server', '.env'));
const dbName = opt('db');
if (!dbName || dbName === srv.DBP_NAME) { console.error('refusing: pass --db <non-production database>'); process.exit(2); }
const ROOT = `http://127.0.0.1:${svc.PROGRAM_CHANGE_PORT}`;
const BASE = `${ROOT}/internal/v1`;
const KEY = svc.PROGRAM_CHANGE_INTERNAL_KEY;

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { if (ok) pass++; else fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + extra}`); };
const idOf = (r) => r.data && (r.data.id || (r.data.pool && r.data.pool.id) || (r.data.policy && r.data.policy.id)
  || (r.data.window && r.data.window.id) || (r.data.request && r.data.request.id));

async function call(method, url, { student, staff, body } = {}) {
  const headers = { 'x-internal-key': KEY, 'content-type': 'application/json' };
  if (student) headers.authorization = `Bearer ${student}`;
  if (staff) {
    headers['x-staff-assertion'] = jwt.sign(
      { sub: String(staff.id), role: staff.role || 'user', request_id: crypto.randomUUID() },
      svc.PROGRAM_CHANGE_STAFF_ASSERTION_KEY,
      { algorithm: 'HS256', audience: 'program-change-service', expiresIn: '60s' });
  }
  const r = await fetch(BASE + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch { /* empty body */ }
  return { status: r.status, data: j && j.data, error: j && j.error && j.error.message, raw: j };
}

(async () => {
  const db = new Client({ host: srv.DBP_HOST, port: srv.DBP_PORT, user: srv.DBP_USER, password: srv.DBP_PASSWORD, database: dbName });
  await db.connect();
  const q = async (s, p) => (await db.query(s, p)).rows;
  const tag = `AT-${Date.now().toString(36)}`;

  const h = await fetch(`${ROOT}/health`); check('0a /health open', h.status === 200, h.status);
  const noKey = await fetch(`${BASE}/student/me`); check('0b missing x-internal-key -> 401', noKey.status === 401, noKey.status);
  const rd = await fetch(`${ROOT}/ready`, { headers: { 'x-internal-key': KEY } }); check('0c /ready reports schema ready', rd.status === 200, rd.status);

  const users = await q('SELECT id, username FROM app.users WHERE is_active = true ORDER BY id LIMIT 12');
  if (users.length < 12) throw new Error('need 12 active users in the test DB');
  const deans = users.slice(0, 10), registrar = users[10], outsider = users[11];
  const stud = (await q(`SELECT s.student_id, s.major FROM app.studentsmajorminor s
      WHERE s.batch IS NOT NULL AND s.major IS NOT NULL
        AND EXISTS (SELECT 1 FROM app.degreeprogressaudit d WHERE d.student_id = s.student_id)
      ORDER BY s.student_id LIMIT 1`))[0];
  const token = crypto.randomBytes(24).toString('hex');
  await q('DELETE FROM app.elective_portal_session WHERE student_id = $1', [stud.student_id]);
  await q("INSERT INTO app.elective_portal_session (id, token_hash, student_id, expires_at, last_seen_at) VALUES (gen_random_uuid(), $1, $2, now() + interval '1 hour', now())",
    [crypto.createHash('sha256').update(token).digest(), stud.student_id]);
  await q('DELETE FROM app.pc_request WHERE student_id = $1', [stud.student_id]);

  const me0 = await call('GET', '/student/me', { student: token });
  check('1 student session accepted, snapshot returned', me0.status === 200 && !!me0.data, JSON.stringify(me0.raw).slice(0, 200));
  check('2 no open window -> window is empty', me0.status === 200 && !(me0.data && me0.data.window), JSON.stringify(me0.data && me0.data.window));

  const admin = { id: deans[0].id, role: 'admin' };
  const poolD = await call('POST', '/admin/pools', { staff: admin, body: { name: `${tag} Deans Office`, description: 'acceptance', memberIds: deans.map((u) => u.id) } });
  const poolR = await call('POST', '/admin/pools', { staff: admin, body: { name: `${tag} Registrar`, description: 'acceptance', memberIds: [registrar.id] } });
  check('seed pools', poolD.status < 300 && poolR.status < 300, `${poolD.status}/${poolR.status} ${poolD.error || poolR.error}`);
  const policy = await call('POST', '/admin/policies', { staff: admin, body: { name: `${tag} Standard`, description: 'acceptance', steps: [
    { name: 'Faculty Council', poolId: idOf(poolD), ruleType: 'PERCENT_AT_LEAST', percent: 50, finalAuthority: false },
    { name: 'Registrar sign-off', poolId: idOf(poolR), ruleType: 'ANY_N', requiredCount: 1, finalAuthority: true }] } });
  check('seed policy (2 steps)', policy.status < 300, `${policy.status} ${policy.error}`);
  const polId = idOf(policy);
  const now = Date.now();
  const win = { title: `${tag} window`, academicYear: '2026-27', opensAt: new Date(now - 3600e3).toISOString(), closesAt: new Date(now + 86400e3).toISOString(), policyId: polId };
  const created = await call('POST', '/admin/windows', { staff: admin, body: win });
  const opened = await call('PUT', `/admin/windows/${idOf(created)}`, { staff: admin, body: { ...win, status: 'OPEN' } });
  check('seed window OPEN', created.status < 300 && opened.status < 300, `${created.status}/${opened.status} ${opened.error}`);

  const adm403 = await call('GET', '/admin/pools', { staff: { id: outsider.id, role: 'user' } });
  check('admin route as non-admin -> 403', adm403.status === 403, adm403.status);
  const noAssert = await fetch(`${BASE}/staff/inbox`, { headers: { 'x-internal-key': KEY } });
  check('staff route without assertion -> 403', noAssert.status === 403, noAssert.status);

  const opts = await call('GET', '/student/options', { student: token });
  check('options returned', opts.status === 200 && !!opts.data, JSON.stringify(opts.raw).slice(0, 200));
  const majors = (opts.data && opts.data.majors) || [];
  const newMajor = majors.find((m) => String(m).trim().toUpperCase() !== String(stud.major).trim().toUpperCase());
  check('catalogue has a different major to choose', !!newMajor, `${majors.length} majors`);
  const prev = await call('POST', '/student/preview', { student: token, body: { changeType: 'MAJOR', requestedMajor: newMajor } });
  const yrs = prev.data && prev.data.proposal && prev.data.proposal.major && prev.data.proposal.major.years;
  check('3 preview returns years with core/elective split', prev.status === 200 && Array.isArray(yrs) && yrs.length > 0, `${prev.status} ${prev.error}`);
  const same = await call('POST', '/student/preview', { student: token, body: { changeType: 'MAJOR', requestedMajor: stud.major } });
  check('4 same major -> 422', same.status === 422, `${same.status} ${same.error}`);
  const eq = await call('POST', '/student/preview', { student: token, body: { changeType: 'MAJOR_AND_MINOR', requestedMajor: newMajor, requestedMinor: newMajor } });
  check('5 major = minor -> 422', eq.status === 422, `${eq.status} ${eq.error}`);

  const sub = await call('POST', '/student/requests', { student: token, body: { changeType: 'MAJOR', requestedMajor: newMajor, reason: 'Acceptance test request, please ignore.' } });
  check('6 submit -> 201', sub.status === 201, `${sub.status} ${sub.error}`);
  const rid = idOf(sub);
  const row = (await q('SELECT status, jsonb_typeof(snapshot) st, jsonb_typeof(proposal) pt FROM app.pc_request WHERE id = $1', [rid]))[0] || {};
  const steps = await q('SELECT step_order, state, required_count, cardinality(member_ids) pool FROM app.pc_request_step WHERE request_id = $1 ORDER BY step_order', [rid]);
  check('6b PENDING, step 1 ACTIVE, snapshot+proposal frozen, pool 10 needs 5', row.status === 'PENDING' && steps[0].state === 'ACTIVE' && row.st === 'object' && row.pt === 'object' && steps[0].required_count === 5 && steps[0].pool === 10, JSON.stringify({ row, steps }));
  const dup = await call('POST', '/student/requests', { student: token, body: { changeType: 'MAJOR', requestedMajor: newMajor, reason: 'Second request while one is pending.' } });
  check('7 second pending request -> 409', dup.status === 409, `${dup.status} ${dup.error}`);

  const vote = (u, decision, comment) => call('POST', `/staff/requests/${rid}/vote`, { staff: { id: u.id, role: 'user' }, body: { decision, comment } });
  const out403 = await call('GET', `/staff/requests/${rid}`, { staff: { id: outsider.id } });
  check('8 staff not in pool -> 403', out403.status === 403, out403.status);
  for (let i = 0; i < 4; i++) await vote(deans[i], 'APPROVE', null);
  const st = (await q('SELECT state FROM app.pc_request_step WHERE request_id=$1 AND step_order=1', [rid]))[0].state;
  check('9a 4 of 10 approve -> still ACTIVE', st === 'ACTIVE', st);
  const dbl = await vote(deans[0], 'APPROVE', null);
  check('10 double vote -> 409', dbl.status === 409, `${dbl.status} ${dbl.error}`);
  await vote(deans[4], 'APPROVE', null);
  const s2 = await q('SELECT step_order, state FROM app.pc_request_step WHERE request_id=$1 ORDER BY step_order', [rid]);
  check('9b 5th approve -> step 1 PASSED, step 2 ACTIVE', s2[0].state === 'PASSED' && s2[1].state === 'ACTIVE', JSON.stringify(s2));
  const nocom = await vote(registrar, 'REJECT', '');
  check('13 reject without comment -> 422', nocom.status === 422, `${nocom.status} ${nocom.error}`);
  const fin = await vote(registrar, 'APPROVE', 'ok');
  const fr = (await q('SELECT status, decided_by FROM app.pc_request WHERE id=$1', [rid]))[0];
  check('12 final authority approves -> APPROVED, decided_by set', fin.status < 300 && fr.status === 'APPROVED' && fr.decided_by === registrar.id, `${fin.status} ${JSON.stringify(fr)}`);

  const applied = await call('POST', `/admin/requests/${rid}/mark-applied`, { staff: admin, body: { note: 'applied in source system (acceptance)' } });
  const ar = (await q('SELECT status FROM app.pc_request WHERE id=$1', [rid]))[0];
  check('15a mark-applied on APPROVED -> APPLIED', applied.status < 300 && ar.status === 'APPLIED', `${applied.status} ${applied.error}`);

  const sub2 = await call('POST', '/student/requests', { student: token, body: { changeType: 'MAJOR', requestedMajor: newMajor, reason: 'Second acceptance request after the first was applied.' } });
  const rid2 = idOf(sub2);
  check('16a new request allowed after the previous one is closed', sub2.status === 201, `${sub2.status} ${sub2.error}`);
  const pend = await call('POST', `/admin/requests/${rid2}/mark-applied`, { staff: admin, body: { note: 'x' } });
  check('15b mark-applied on PENDING -> 409', pend.status === 409, `${pend.status}`);
  for (let i = 0; i < 6; i++) await call('POST', `/staff/requests/${rid2}/vote`, { staff: { id: deans[i].id }, body: { decision: 'REJECT', comment: 'not eligible' } });
  const r2 = (await q('SELECT status FROM app.pc_request WHERE id=$1', [rid2]))[0];
  const s3 = await q('SELECT state FROM app.pc_request_step WHERE request_id=$1 ORDER BY step_order', [rid2]);
  check('11 6 of 10 reject -> step FAILED, request REJECTED', r2.status === 'REJECTED' && s3[0].state === 'FAILED', JSON.stringify({ r2, s3 }));

  const sub3 = await call('POST', '/student/requests', { student: token, body: { changeType: 'MAJOR', requestedMajor: newMajor, reason: 'Third acceptance request to test withdraw.' } });
  const rid3 = idOf(sub3);
  const wd = await call('POST', `/student/requests/${rid3}/withdraw`, { student: token });
  const w3 = (await q('SELECT status FROM app.pc_request WHERE id=$1', [rid3]))[0];
  const w3s = await q('SELECT state FROM app.pc_request_step WHERE request_id=$1', [rid3]);
  check('16 withdraw -> WITHDRAWN, steps SKIPPED', wd.status < 300 && w3.status === 'WITHDRAWN' && w3s.every((s) => s.state === 'SKIPPED'), JSON.stringify({ s: wd.status, w3, w3s }));

  const sub4 = await call('POST', '/student/requests', { student: token, body: { changeType: 'MAJOR', requestedMajor: newMajor, reason: 'Fourth acceptance request for the in-flight policy edit.' } });
  const rid4 = idOf(sub4);
  await call('PUT', `/admin/policies/${polId}`, { staff: admin, body: { name: `${tag} Standard`, description: 'edited', steps: [{ name: 'Only one', poolId: idOf(poolR), ruleType: 'ALL', finalAuthority: true }] } });
  const s4 = await q('SELECT name FROM app.pc_request_step WHERE request_id=$1 ORDER BY step_order', [rid4]);
  check('14 policy edited while in flight -> request keeps its original 2 steps', s4.length === 2 && s4[0].name === 'Faculty Council', JSON.stringify(s4));
  await call('POST', `/student/requests/${rid4}/withdraw`, { student: token });

  let upd = ''; try { await q("UPDATE app.pc_audit_event SET actor_id = 'x' WHERE request_id = $1", [rid]); } catch (e) { upd = e.message; }
  check('17 audit update rejected (append-only)', /append-only/.test(upd), upd);
  const ev = await q('SELECT event_type, count(*)::int n FROM app.pc_audit_event WHERE request_id=$1 GROUP BY 1', [rid]);
  const have = Object.fromEntries(ev.map((e) => [e.event_type, e.n]));
  check('18 audit rows for submit/activate/vote/pass/approve/apply', ['REQUEST_SUBMITTED', 'STEP_ACTIVATED', 'VOTE_CAST', 'STEP_PASSED', 'REQUEST_APPROVED', 'REQUEST_APPLIED'].every((k) => have[k] > 0), JSON.stringify(have));

  const u = new URL(svc.PROGRAM_CHANGE_DATABASE_URL);
  const svcDb = new Client({ host: u.hostname, port: u.port, user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), database: u.pathname.slice(1) });
  await svcDb.connect();
  let denied = '', pw = '', aud = '';
  try { await svcDb.query('UPDATE app.studentsmajorminor SET major = major WHERE false'); } catch (e) { denied = e.message; }
  try { await svcDb.query('SELECT password FROM app.users LIMIT 1'); } catch (e) { pw = e.message; }
  try { await svcDb.query("DELETE FROM app.pc_audit_event WHERE false"); } catch (e) { aud = e.message; }
  await svcDb.end();
  check('19a role pc_service cannot write studentsmajorminor', /permission denied/.test(denied), denied);
  check('19b role pc_service cannot read users.password', /permission denied/.test(pw), pw);
  check('19c role pc_service cannot delete audit rows', /permission denied/.test(aud), aud);

  await db.end();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('ABORTED:', e.message); process.exit(1); });
