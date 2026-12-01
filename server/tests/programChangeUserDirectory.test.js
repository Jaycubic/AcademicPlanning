'use strict';
// The approver-pool picker lists every active user from app.users (the Rust endpoint caps at 25 and needs a search term).
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { listActiveUsers } = require('../service/programChange/userDirectory');

const fakeDb = (rows) => {
  const calls = [];
  return { calls, query: async (sql, opts) => { calls.push({ sql: sql.replace(/\s+/g, ' ').trim(), replacements: opts?.replacements }); return rows; } };
};

describe('listActiveUsers', () => {
  test('returns camelCase summaries and never selects password or token columns', async () => {
    const db = fakeDb([{ id: 5, username: 'Program Office', email: 'programoffice@flame.edu.in', department: null }]);
    const out = await listActiveUsers(db);
    assert.deepEqual(out, [{ id: 5, username: 'Program Office', email: 'programoffice@flame.edu.in', department: null }]);
    assert.match(db.calls[0].sql, /FROM app\.users/);
    assert.match(db.calls[0].sql, /is_active = true/);
    assert.doesNotMatch(db.calls[0].sql, /password|token|secret/i);
  });

  test('filters by search on username or email with a bound parameter, not string concatenation', async () => {
    const db = fakeDb([]);
    await listActiveUsers(db, { search: "o'brien" });
    assert.equal(db.calls[0].replacements.search, "o'brien");
    assert.match(db.calls[0].sql, /ILIKE '%' \|\| :search \|\| '%'/);
    assert.doesNotMatch(db.calls[0].sql, /o'brien/);
  });

  test('treats a blank search as list-everything', async () => {
    const db = fakeDb([]);
    await listActiveUsers(db, { search: '   ' });
    assert.equal(db.calls[0].replacements.search, '');
  });

  test('caps the result size and ignores a silly limit', async () => {
    const db = fakeDb([]);
    await listActiveUsers(db, { limit: 999999 });
    assert.equal(db.calls[0].replacements.limit, 1000);
    await listActiveUsers(db, { limit: -5 });
    assert.equal(db.calls[1].replacements.limit, 1000);
    await listActiveUsers(db, { limit: 50 });
    assert.equal(db.calls[2].replacements.limit, 50);
  });
});
