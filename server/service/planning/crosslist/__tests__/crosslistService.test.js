// server/service/planning/crosslist/__tests__/crosslistService.test.js
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { parseConflictCodes } = require('../ruleParser');
const { cleanScopeName, appliesToStudent } = require('../conflictIndex');

/**
 * In-memory simulated repo to test idempotence and admin preservation
 * without requiring a live Postgres instance (rule 1 & 7).
 */
class FakeCrosslistRepo {
  constructor() {
    this.masterRules = [];
    this.snapshotRules = [];
    this.nextId = 1;
  }

  addMasterRule({ batch, major, minor, course_code, negative_prerequisites }) {
    const id = this.nextId++;
    const rule = { id, batch, major, minor, course_code, negative_prerequisites };
    this.masterRules.push(rule);
    return rule;
  }

  simulateSnapshot(cycleId, scopeBatches, user = null) {
    let created = 0;
    let updated = 0;
    let preserved = 0;

    const batches = scopeBatches || [];
    const masterFiltered = this.masterRules.filter(m => batches.includes(m.batch));

    for (const master of masterFiltered) {
      const mainCode = String(master.course_code || '').trim().toUpperCase();
      const conflicts = parseConflictCodes(master.negative_prerequisites).filter(c => c !== mainCode);

      // Unique match on (cycle_id, batch, major, minor, course_code)
      const existing = this.snapshotRules.find(r =>
        r.cycle_id === cycleId &&
        cleanScopeName(r.batch) === cleanScopeName(master.batch) &&
        cleanScopeName(r.major) === cleanScopeName(master.major) &&
        cleanScopeName(r.minor) === cleanScopeName(master.minor) &&
        r.course_code === mainCode
      );

      if (existing) {
        // If admin modified it, preserve admin decisions!
        if (existing.updated_by !== null || existing.source === 'MANUAL') {
          preserved++;
          continue;
        }

        const curr = existing.conflict_codes.slice().sort().join(',');
        const next = conflicts.slice().sort().join(',');
        if (curr !== next) {
          existing.conflict_codes = conflicts;
          existing.updated_at = new Date();
          updated++;
        } else {
          preserved++;
        }
      } else {
        const newRow = {
          id: this.nextId++,
          cycle_id: cycleId,
          batch: master.batch,
          major: master.major || null,
          minor: master.minor || null,
          course_code: mainCode,
          conflict_codes: conflicts,
          source: 'MASTER',
          master_rule_id: master.id,
          status: 'ACTIVE',
          created_by: user?.id || null,
          updated_by: null,
          created_at: new Date(),
          updated_at: new Date(),
        };
        this.snapshotRules.push(newRow);
        created++;
      }
    }

    return { created, updated, preserved, total: this.snapshotRules.length };
  }
}

describe('Crosslist - snapshot idempotence & admin preservation', () => {
  it('snapshotFromMaster twice yields the exact same rows', () => {
    const repo = new FakeCrosslistRepo();
    repo.addMasterRule({
      batch: 'UG2024',
      major: 'Computer Science',
      minor: null,
      course_code: 'CS101',
      negative_prerequisites: 'CS102, CS103',
    });
    repo.addMasterRule({
      batch: 'UG2024',
      major: null,
      minor: null,
      course_code: 'MAT101',
      negative_prerequisites: 'MAT102',
    });

    // Run 1: initial snapshot
    const run1 = repo.simulateSnapshot(1, ['UG2024']);
    assert.equal(run1.created, 2);
    assert.equal(run1.updated, 0);
    assert.equal(run1.preserved, 0);
    assert.equal(repo.snapshotRules.length, 2);

    // Run 2: idempotent re-run
    const run2 = repo.simulateSnapshot(1, ['UG2024']);
    assert.equal(run2.created, 0);
    assert.equal(run2.updated, 0);
    assert.equal(run2.preserved, 2);
    assert.equal(repo.snapshotRules.length, 2);
  });

  it('admin edits survive a second snapshot (Rule R3)', () => {
    const repo = new FakeCrosslistRepo();
    const master1 = repo.addMasterRule({
      batch: 'UG2024',
      major: 'Economics',
      minor: null,
      course_code: 'ECO101',
      negative_prerequisites: 'ECO102',
    });

    // 1. Initial snapshot
    repo.simulateSnapshot(1, ['UG2024']);
    assert.equal(repo.snapshotRules.length, 1);
    assert.deepEqual(repo.snapshotRules[0].conflict_codes, ['ECO102']);

    // 2. Admin edits the rule in the cycle (adds ECO103, marks updated_by)
    repo.snapshotRules[0].conflict_codes = ['ECO102', 'ECO103'];
    repo.snapshotRules[0].updated_by = 42; // Admin ID

    // 3. Second snapshot from master
    const run2 = repo.simulateSnapshot(1, ['UG2024']);
    assert.equal(run2.preserved, 1);
    assert.equal(run2.updated, 0);

    // Verify admin edits were NOT overwritten
    assert.deepEqual(repo.snapshotRules[0].conflict_codes, ['ECO102', 'ECO103']);
    assert.equal(repo.snapshotRules[0].updated_by, 42);
  });

  it('manual rules created by admin survive re-snapshot', () => {
    const repo = new FakeCrosslistRepo();
    repo.simulateSnapshot(1, ['UG2024']);

    // Admin adds a manual rule directly
    repo.snapshotRules.push({
      id: 99,
      cycle_id: 1,
      batch: 'UG2024',
      major: 'Philosophy',
      minor: null,
      course_code: 'PHI101',
      conflict_codes: ['PHI102'],
      source: 'MANUAL',
      status: 'ACTIVE',
      created_by: 42,
      updated_by: null,
    });

    // Master has no PHI101, re-run snapshot
    const run = repo.simulateSnapshot(1, ['UG2024']);
    assert.equal(repo.snapshotRules.length, 1);
    assert.equal(repo.snapshotRules[0].course_code, 'PHI101');
    assert.equal(repo.snapshotRules[0].source, 'MANUAL');
  });
});
