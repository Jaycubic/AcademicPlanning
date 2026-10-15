// server/service/planning/workflow/__tests__/stageService.test.js
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { enrichStages, canCompleteStage, computeStale } = require('../stageService');
const { STAGE_KEYS, STAGE_UPSTREAM_MAP } = require('../stageDefinitions');

describe('Stage Service - Workflow Logic', () => {
  it('enrichStages returns all 9 stages in defined order', () => {
    const rawStages = [
      { stage_key: 'SETUP', status: 'NOT_STARTED', data_version: 0, upstream_versions: {} },
    ];
    const enriched = enrichStages(rawStages);
    assert.equal(enriched.length, 9);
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

    const crosslist = enriched.find(s => s.stage_key === 'CROSSLIST');
    assert.equal(crosslist.is_blocked, true);
  });

  it('Completing SETUP unblocks CROSSLIST, but ALLOCATION remains blocked until CROSSLIST is COMPLETED', () => {
    const rawStages = [
      { stage_key: 'SETUP', status: 'COMPLETED', data_version: 1, upstream_versions: {} },
      { stage_key: 'CROSSLIST', status: 'IN_PROGRESS', data_version: 0, upstream_versions: { SETUP: 1 } },
      { stage_key: 'ALLOCATION', status: 'NOT_STARTED', data_version: 0, upstream_versions: {} },
    ];
    const enriched = enrichStages(rawStages);
    const crosslist = enriched.find(s => s.stage_key === 'CROSSLIST');
    assert.equal(crosslist.is_blocked, false);

    const alloc = enriched.find(s => s.stage_key === 'ALLOCATION');
    // ALLOCATION upstream: [SETUP, CROSSLIST] -> CROSSLIST is IN_PROGRESS, not COMPLETED -> blocked
    assert.equal(alloc.is_blocked, true);
  });

  it('canCompleteStage blocks completion when any upstream is incomplete', () => {
    const stageRows = [
      { stage_key: 'SETUP', status: 'IN_PROGRESS' },
      { stage_key: 'CROSSLIST', status: 'IN_PROGRESS' },
    ];

    const crosslistCheck = canCompleteStage('CROSSLIST', stageRows);
    assert.equal(crosslistCheck.allowed, false);
    assert.match(crosslistCheck.reason, /Upstream stage "SETUP" must be COMPLETED/);

    const setupCheck = canCompleteStage('SETUP', stageRows);
    assert.equal(setupCheck.allowed, true);
  });

  it('canCompleteStage allows completion when all upstreams are COMPLETED', () => {
    const stageRows = [
      { stage_key: 'SETUP', status: 'COMPLETED' },
      { stage_key: 'CROSSLIST', status: 'COMPLETED' },
      { stage_key: 'ALLOCATION', status: 'IN_PROGRESS' },
    ];

    const allocCheck = canCompleteStage('ALLOCATION', stageRows);
    assert.equal(allocCheck.allowed, true);
  });

  it('computeStale detects staleness when upstream data_version exceeds captured version', () => {
    // CROSSLIST was completed when SETUP was at version 1
    const stageRows = [
      { stage_key: 'SETUP', status: 'COMPLETED', data_version: 1, upstream_versions: {} },
      { stage_key: 'CROSSLIST', status: 'COMPLETED', data_version: 1, upstream_versions: { SETUP: 1 } },
      { stage_key: 'ALLOCATION', status: 'COMPLETED', data_version: 1, upstream_versions: { SETUP: 1, CROSSLIST: 1 } },
    ];

    let staleMap = computeStale(stageRows);
    assert.equal(staleMap.CROSSLIST, false);
    assert.equal(staleMap.ALLOCATION, false);

    // Now SETUP is reopened / mutated and bumped to version 2
    stageRows[0].data_version = 2;
    stageRows[0].status = 'REOPENED';

    staleMap = computeStale(stageRows);
    assert.equal(staleMap.CROSSLIST, true, 'CROSSLIST should be stale because SETUP version 2 > captured 1');
    assert.equal(staleMap.ALLOCATION, true, 'ALLOCATION should be stale because SETUP version 2 > captured 1');
  });

  it('NOT_STARTED stages are not marked stale even if upstream version is bumped', () => {
    const stageRows = [
      { stage_key: 'SETUP', status: 'COMPLETED', data_version: 3, upstream_versions: {} },
      { stage_key: 'CROSSLIST', status: 'NOT_STARTED', data_version: 0, upstream_versions: {} },
    ];
    const staleMap = computeStale(stageRows);
    assert.equal(staleMap.CROSSLIST, false);
  });
});
