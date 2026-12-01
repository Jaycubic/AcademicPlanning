// server/service/planning/workflow/__tests__/stageService.test.js
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { enrichStages, canCompleteStage, computeStale, isWorkingStep } = require('../stageService');
const {
  STAGE_KEYS,
  STAGE_UPSTREAM_MAP,
  STAGE_STALE_UPSTREAM_MAP,
} = require('../stageDefinitions');

describe('Stage Service - Workflow Logic', () => {
  it('enrichStages returns all 7 stages in defined order', () => {
    const rawStages = [
      { stage_key: 'SETUP', status: 'NOT_STARTED', data_version: 0, upstream_versions: {} },
    ];
    const enriched = enrichStages(rawStages);
    assert.equal(enriched.length, 7);
    assert.deepEqual(enriched.map(s => s.stage_key), STAGE_KEYS);
  });

  it('SETUP is never blocked since it has no upstream dependencies', () => {
    const rawStages = STAGE_KEYS.map(k => ({
      stage_key: k,
      status: 'NOT_STARTED',
      data_version: 0,
      upstream_versions: {},
    }));
    const enriched = enrichStages(rawStages);
    const setup = enriched.find(s => s.stage_key === 'SETUP');
    assert.equal(setup.is_blocked, false);

    const allocation = enriched.find(s => s.stage_key === 'ALLOCATION');
    assert.equal(allocation.is_blocked, true);
  });

  it('ALLOCATION remains blocked until combined SETUP is completed', () => {
    const rawStages = [
      { stage_key: 'SETUP', status: 'IN_PROGRESS', data_version: 1, upstream_versions: {} },
      { stage_key: 'ALLOCATION', status: 'NOT_STARTED', data_version: 0, upstream_versions: {} },
    ];
    const enriched = enrichStages(rawStages);
    const alloc = enriched.find(s => s.stage_key === 'ALLOCATION');
    assert.equal(alloc.is_blocked, true);

    rawStages[0].status = 'COMPLETED';
    assert.equal(enrichStages(rawStages).find(s => s.stage_key === 'ALLOCATION').is_blocked, false);
  });

  it('canCompleteStage allows Setup completion and blocks downstream until complete', () => {
    const stageRows = [
      { stage_key: 'SETUP', status: 'IN_PROGRESS' },
      { stage_key: 'ALLOCATION', status: 'NOT_STARTED' },
    ];

    const setupCheck = canCompleteStage('SETUP', stageRows);
    assert.equal(setupCheck.allowed, true);
    const allocationCheck = canCompleteStage('ALLOCATION', stageRows);
    assert.equal(allocationCheck.allowed, false);
    assert.match(allocationCheck.reason, /Upstream stage "SETUP" must be COMPLETED/);
  });

  it('canCompleteStage allows completion when all upstreams are COMPLETED', () => {
    const stageRows = [
      { stage_key: 'SETUP', status: 'COMPLETED' },
      { stage_key: 'ALLOCATION', status: 'IN_PROGRESS' },
    ];

    const allocCheck = canCompleteStage('ALLOCATION', stageRows);
    assert.equal(allocCheck.allowed, true);
  });

  it('has no Capacity stage; Student Electives sits in Build between Course Review and Sectioning', () => {
    assert.deepEqual(STAGE_KEYS, [
      'SETUP', 'ALLOCATION', 'COURSE_REVIEW', 'ELECTIVES', 'SECTIONING', 'FACULTY', 'FINAL',
    ]);
    assert.equal(STAGE_KEYS.includes('CAPACITY'), false);
    assert.deepEqual(STAGE_UPSTREAM_MAP.COURSE_REVIEW, ['SETUP']);
    assert.deepEqual(STAGE_UPSTREAM_MAP.ELECTIVES, ['SETUP']);
    assert.deepEqual(STAGE_STALE_UPSTREAM_MAP.ELECTIVES, ['SETUP', 'ALLOCATION', 'COURSE_REVIEW']);
    assert.deepEqual(STAGE_UPSTREAM_MAP.SECTIONING, ['ELECTIVES']);
  });

  it('marks Sectioning stale after Allocate / Course Review / Electives data changes', () => {
    assert.deepEqual(STAGE_STALE_UPSTREAM_MAP.SECTIONING, [
      'SETUP',
      'ALLOCATION',
      'COURSE_REVIEW',
      'ELECTIVES',
    ]);

    const rows = [
      { stage_key: 'SETUP', status: 'COMPLETED', data_version: 1, upstream_versions: {} },
      { stage_key: 'ALLOCATION', status: 'IN_PROGRESS', data_version: 1, upstream_versions: {} },
      { stage_key: 'COURSE_REVIEW', status: 'COMPLETED', data_version: 1, upstream_versions: {} },
      { stage_key: 'ELECTIVES', status: 'COMPLETED', data_version: 1, upstream_versions: {} },
      {
        stage_key: 'SECTIONING',
        status: 'IN_PROGRESS',
        data_version: 1,
        upstream_versions: { SETUP: 1, ALLOCATION: 1, COURSE_REVIEW: 1, ELECTIVES: 1 },
      },
    ];

    rows.find(stage => stage.stage_key === 'ALLOCATION').data_version = 2;
    assert.equal(computeStale(rows).SECTIONING, true);
  });

  it('computeStale detects staleness when upstream data_version exceeds captured version', () => {
    const stageRows = [
      { stage_key: 'SETUP', status: 'COMPLETED', data_version: 1, upstream_versions: {} },
      { stage_key: 'ALLOCATION', status: 'COMPLETED', data_version: 1, upstream_versions: { SETUP: 1 } },
    ];

    let staleMap = computeStale(stageRows);
    assert.equal(staleMap.ALLOCATION, false);

    // Now SETUP is reopened / mutated and bumped to version 2
    stageRows[0].data_version = 2;
    stageRows[0].status = 'REOPENED';

    staleMap = computeStale(stageRows);
    assert.equal(staleMap.ALLOCATION, true, 'ALLOCATION should be stale because SETUP version 2 > captured 1');
  });

  it('NOT_STARTED stages are not marked stale even if upstream version is bumped', () => {
    const stageRows = [
      { stage_key: 'SETUP', status: 'COMPLETED', data_version: 3, upstream_versions: {} },
      { stage_key: 'ALLOCATION', status: 'NOT_STARTED', data_version: 0, upstream_versions: {} },
    ];
    const staleMap = computeStale(stageRows);
    assert.equal(staleMap.ALLOCATION, false);
  });

  it('Allocation and Course Review are working steps; Student Electives is completable (it freezes demand)', () => {
    assert.equal(isWorkingStep('ALLOCATION'), true);
    assert.equal(isWorkingStep('COURSE_REVIEW'), true);
    assert.equal(isWorkingStep('ELECTIVES'), false);
    assert.equal(isWorkingStep('SECTIONING'), false);
  });
});
