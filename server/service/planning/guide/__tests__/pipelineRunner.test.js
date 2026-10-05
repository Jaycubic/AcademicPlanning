// server/service/planning/guide/__tests__/pipelineRunner.test.js
'use strict';

const pipelineRunner = require('../pipelineRunner');
const { PlanCycle } = require('../../../../models/planning');
const { runPreflight } = require('../../preflightService');
const { runDemand } = require('../../demandService');
const { runCopyForward } = require('../../copyForwardService');
const rustPlanningProxy = require('../../rustPlanningProxy');
const { getReadiness } = require('../readiness');

jest.mock('../../../../models/planning', () => ({
  PlanCycle: {
    findByPk: jest.fn(),
  },
}));

jest.mock('../../../../queues/planningQueue', () => ({
  redisConnection: {
    set: jest.fn().mockResolvedValue('OK'),
    del: jest.fn().mockResolvedValue(1),
  },
}));

jest.mock('../../preflightService', () => ({
  runPreflight: jest.fn(),
}));

jest.mock('../../demandService', () => ({
  runDemand: jest.fn(),
}));

jest.mock('../../copyForwardService', () => ({
  runCopyForward: jest.fn(),
}));

jest.mock('../../rustPlanningProxy', () => ({
  apply: jest.fn(),
  validate: jest.fn(),
}));

jest.mock('../readiness', () => ({
  getReadiness: jest.fn().mockResolvedValue({ next_step_key: 'DATA_QUALITY' }),
}));

jest.mock('../../auditLogger', () => ({
  logAudit: jest.fn().mockResolvedValue(true),
}));

describe('pipelineRunner', () => {
  let mockCycle;

  beforeEach(() => {
    jest.clearAllMocks();
    mockCycle = {
      id: 10,
      academic_year: 'AY 2027-28',
      status: 'DRAFT',
      config: { start: { copy_forward: { source: 'NONE' } }, runs: {} },
      save: jest.fn().mockResolvedValue(true),
      reload: jest.fn().mockResolvedValue(true),
    };
    PlanCycle.findByPk.mockResolvedValue(mockCycle);
  });

  test('preflight with blockers stops execution and marks overall BLOCKED', async () => {
    runPreflight.mockResolvedValue({
      ok: false,
      blockers: [{ code: 'LEDGER_EMPTY', message: 'No rows' }],
      warnings: [],
    });

    const res = await pipelineRunner.run(10, {}, { user: { userId: 1 } });

    expect(res.state).toBe('BLOCKED');
    expect(res.steps.length).toBe(1);
    expect(res.steps[0].step).toBe('PREFLIGHT');
    expect(res.steps[0].state).toBe('BLOCKED');
    expect(runDemand).not.toHaveBeenCalled();
  });

  test('skips copy-forward when source is NONE', async () => {
    runPreflight.mockResolvedValue({ ok: true, blockers: [], warnings: [] });
    runDemand.mockResolvedValue({ inserted: 10, updated: 0 });
    rustPlanningProxy.apply.mockResolvedValue({ offerings_processed: 10, sections_created: 20 });
    rustPlanningProxy.validate.mockResolvedValue({ findings: [] });

    const res = await pipelineRunner.run(10, {
      copy_forward: { source: 'NONE' },
    });

    const cfStep = res.steps.find((s) => s.step === 'COPY_FORWARD');
    expect(cfStep).toBeDefined();
    expect(cfStep.state).toBe('SKIPPED');
    expect(runCopyForward).not.toHaveBeenCalled();
  });

  test('ENGINE_DOWN at sectioning marks step FAILED and leaves prior steps DONE', async () => {
    runPreflight.mockResolvedValue({ ok: true, blockers: [], warnings: [] });
    runDemand.mockResolvedValue({ inserted: 10, updated: 0 });
    rustPlanningProxy.apply.mockRejectedValue({ code: 'RUST_DOWN', message: 'Connection refused' });

    const res = await pipelineRunner.run(10, {});

    expect(res.state).toBe('FAILED');
    const secStep = res.steps.find((s) => s.step === 'SECTIONING');
    expect(secStep.state).toBe('FAILED');
    expect(secStep.code).toBe('ENGINE_DOWN');

    const pfStep = res.steps.find((s) => s.step === 'PREFLIGHT');
    expect(pfStep.state).toBe('DONE');
    const dmStep = res.steps.find((s) => s.step === 'DEMAND');
    expect(dmStep.state).toBe('DONE');
  });

  test('validation with errors completes with NEEDS_ATTENTION', async () => {
    runPreflight.mockResolvedValue({ ok: true, blockers: [], warnings: [] });
    runDemand.mockResolvedValue({ inserted: 10, updated: 0 });
    rustPlanningProxy.apply.mockResolvedValue({ offerings_processed: 10, sections_created: 20 });
    rustPlanningProxy.validate.mockResolvedValue({
      findings: [
        { rule_id: 'V001', severity: 'ERROR', message: 'No department' },
      ],
    });

    const res = await pipelineRunner.run(10, {});

    expect(res.state).toBe('NEEDS_ATTENTION');
    const valStep = res.steps.find((s) => s.step === 'VALIDATE');
    expect(valStep.state).toBe('NEEDS_ATTENTION');
    expect(valStep.errors.length).toBe(1);
  });
});
