// node --test ops/program-change/lib.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const { newSecrets, serviceEnv, serverEnvAdditions, grantSql, ROLE } = require('./lib.cjs');

test('secrets: both keys are >= 32 bytes, different from each other, and random per call', () => {
  const a = newSecrets(), b = newSecrets();
  for (const k of ['internalKey', 'staffAssertionKey']) assert.ok(a[k].length >= 64);
  assert.notEqual(a.internalKey, a.staffAssertionKey);
  assert.notEqual(a.internalKey, b.internalKey);
  assert.match(a.rolePassword, /^[0-9a-f]{48}$/);
});

test('service env uses the least-privilege role, loopback bind, and URL-encodes the password', () => {
  const env = serviceEnv({ db: { host: '127.0.0.1', port: 5432, name: 'academicplanning' }, secrets: { rolePassword: 'p@ss/w:rd', internalKey: 'i'.repeat(64), staffAssertionKey: 's'.repeat(64) }, port: 8052 });
  assert.match(env, /^PROGRAM_CHANGE_DATABASE_URL=postgresql:\/\/pc_service:p%40ss%2Fw%3Ard@127\.0\.0\.1:5432\/academicplanning$/m);
  assert.match(env, /^PROGRAM_CHANGE_BIND_ADDR=127\.0\.0\.1$/m);
  assert.match(env, /^PROGRAM_CHANGE_PORT=8052$/m);
  assert.match(env, /^PROGRAM_CHANGE_INTERNAL_KEY=i{64}$/m);
  assert.ok(!/DBP_|postgres:/.test(env), 'must not reuse the application DB user');
});

test('server env additions carry the same two keys and the loopback URL', () => {
  const add = serverEnvAdditions({ internalKey: 'i'.repeat(64), staffAssertionKey: 's'.repeat(64) }, 8052);
  assert.match(add, /^PROGRAM_CHANGE_SERVICE_URL=http:\/\/127\.0\.0\.1:8052$/m);
  assert.match(add, /^PROGRAM_CHANGE_INTERNAL_KEY=i{64}$/m);
  assert.match(add, /^PROGRAM_CHANGE_STAFF_ASSERTION_KEY=s{64}$/m);
});

test('grants: read-only on source tables, no write on students, append-only audit, column-limited users', () => {
  const sql = grantSql();
  assert.match(sql, /GRANT SELECT ON app\.studentsmajorminor, app\.degreeprogressaudit, app\.annexure, app\.batch_academic_years TO pc_service/);
  assert.match(sql, /GRANT SELECT \(id, username, email, department, is_active\) ON app\.users TO pc_service/);
  assert.match(sql, /GRANT SELECT, UPDATE \(last_seen_at\) ON app\.elective_portal_session TO pc_service/);
  assert.match(sql, /GRANT SELECT, INSERT ON app\.pc_audit_event TO pc_service/);
  assert.ok(!/studentsmajorminor[^;]*(INSERT|UPDATE|DELETE)/.test(sql));
  assert.ok(!/SUPERUSER|CREATEDB|CREATEROLE/.test(sql.replace(/NOSUPERUSER|NOCREATEDB|NOCREATEROLE/g, '')));
  assert.equal(ROLE, 'pc_service');
});
