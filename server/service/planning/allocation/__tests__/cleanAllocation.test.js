'use strict';
// cleanAllocation wipes a cycle's allocation rows and run history so the next run starts from nothing
// (the "core rows are never removed" rule otherwise keeps stale ALLOCATED rows forever).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { cleanAllocation } = require('../cleanAllocation');

const fakeDb = (counts = {}) => {
  const calls = [];
  return {
    calls,
    query: async (sql, opts) => {
      calls.push({ sql: sql.replace(/\s+/g, ' ').trim(), replacements: opts?.replacements });
      const table = /DELETE FROM app\.(\w+)/.exec(sql)?.[1];
      return [[], { rowCount: counts[table] ?? 0 }];
    },
  };
};

describe('cleanAllocation', () => {
  it('deletes allocation rows and runs for exactly the given cycle', async () => {
    const db = fakeDb({ plan_allocation: 5, plan_allocation_run: 2 });
    const out = await cleanAllocation(db, 25);
    assert.deepEqual(out, { cycleId: 25, allocationRows: 5, runs: 2 });
    assert.equal(db.calls.length, 2);
    for (const c of db.calls) assert.deepEqual(c.replacements, { cycleId: 25 });
    assert.match(db.calls[0].sql, /DELETE FROM app\.plan_allocation WHERE cycle_id = :cycleId/);
    assert.match(db.calls[1].sql, /DELETE FROM app\.plan_allocation_run WHERE cycle_id = :cycleId/);
  });

  it('deletes rows before runs so a run foreign key never blocks', async () => {
    const db = fakeDb();
    await cleanAllocation(db, 24);
    assert.match(db.calls[0].sql, /plan_allocation WHERE/);
    assert.match(db.calls[1].sql, /plan_allocation_run WHERE/);
  });

  it('rejects a missing or non-numeric cycle id without touching the database', async () => {
    for (const bad of [undefined, null, 'x', 0, -1, 1.5]) {
      const db = fakeDb();
      await assert.rejects(() => cleanAllocation(db, bad), /cycle id/i);
      assert.equal(db.calls.length, 0);
    }
  });
});
