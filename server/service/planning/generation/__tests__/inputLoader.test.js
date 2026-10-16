// server/service/planning/generation/__tests__/inputLoader.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const sequelize = require('../../../../config/connection');
const {
  loadAnnexureInputs,
  loadDemandInputs,
  loadPriorCycleInputs,
  loadSectioningRules,
} = require('../inputLoader');

test('inputLoader: loadAnnexureInputs queries using academic_year replacement', async () => {
  const origQuery = sequelize.query;
  let capturedSql = '';
  let capturedOptions = null;

  sequelize.query = async (sql, options) => {
    capturedSql = sql;
    capturedOptions = options;
    return [{ id: 1, course_code: 'TEST101' }];
  };

  try {
    const cycle = { academic_year: 'AY 2027-28' };
    const fakeTx = { id: 'tx-1' };
    const res = await loadAnnexureInputs({ cycle, transaction: fakeTx });

    assert.equal(res.length, 1);
    assert.ok(capturedSql.includes('app.annexure'));
    assert.equal(capturedOptions.replacements.ay, 'AY 2027-28');
    assert.equal(capturedOptions.transaction, fakeTx);
  } finally {
    sequelize.query = origQuery;
  }
});

test('inputLoader: loadDemandInputs aggregates by student_id and academic_year', async () => {
  const origQuery = sequelize.query;
  let capturedSql = '';
  let capturedOptions = null;

  sequelize.query = async (sql, options) => {
    capturedSql = sql;
    capturedOptions = options;
    return [{ batch: 'UGLE2026', semester: 'Sem-3', course_code: 'CS101', demand: 25 }];
  };

  try {
    const cycle = { academic_year: 'AY 2027-28', workflow_version: 1 };
    const fakeTx = { id: 'tx-2' };
    const res = await loadDemandInputs({ cycle, transaction: fakeTx });

    assert.equal(res.length, 1);
    assert.ok(capturedSql.includes('app.annexurestudentcourses'));
    assert.ok(capturedSql.includes('COUNT(DISTINCT s.student_id)'));
    assert.equal(capturedOptions.replacements.ay, 'AY 2027-28');
    assert.equal(capturedOptions.transaction, fakeTx);
  } finally {
    sequelize.query = origQuery;
  }
});

test('inputLoader: loadDemandInputs reads from v_plan_course_headcount when workflow_version is 2', async () => {
  const origQuery = sequelize.query;
  let capturedSql = '';
  let capturedOptions = null;

  sequelize.query = async (sql, options) => {
    capturedSql = sql;
    capturedOptions = options;
    return [{ batch: 'UGLE2026', semester: 'Sem-3', course_code: 'CS101', demand: 45 }];
  };

  try {
    const cycle = { id: 42, academic_year: 'AY 2027-28', workflow_version: 2 };
    const fakeTx = { id: 'tx-v2' };
    const res = await loadDemandInputs({ cycle, transaction: fakeTx });

    assert.equal(res.length, 1);
    assert.ok(capturedSql.includes('app.v_plan_course_headcount'));
    assert.ok(capturedSql.includes('app.plan_capacity_review'));
    assert.ok(capturedSql.includes('app.plan_course_decision'));
    assert.ok(capturedSql.includes("NOT IN ('DROPPED', 'FROZEN')"));
    assert.equal(capturedOptions.replacements.cycleId, 42);
    assert.equal(capturedOptions.transaction, fakeTx);
  } finally {
    sequelize.query = origQuery;
  }
});

test('inputLoader: loadPriorCycleInputs returns empty when prior_cycle_id is missing', async () => {
  const cycle = { id: 1, prior_cycle_id: null };
  const res = await loadPriorCycleInputs({ cycle });

  assert.equal(res.priorCycle, null);
  assert.deepEqual(res.priorOfferings, []);
  assert.deepEqual(res.priorSections, []);
});
