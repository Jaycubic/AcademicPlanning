// server/service/planning/guide/__tests__/readinessRules.test.js
'use strict';

const { evaluateReadiness, STEP_KEYS, STEP_OWNERS, STEP_TITLES } = require('../readinessRules');

describe('readinessRules', () => {
  test('all 12 keys exist in STEP_KEYS with matching titles and owners', () => {
    expect(STEP_KEYS.length).toBe(12);
    for (const key of STEP_KEYS) {
      expect(STEP_TITLES[key]).toBeDefined();
      expect(STEP_OWNERS[key]).toBeDefined();
    }
  });

  test('empty ledger -> LEDGER is BLOCKED and next_step_key is LEDGER', () => {
    const res = evaluateReadiness({
      cycle: { id: 1, status: 'DRAFT' },
      ledger: { total_rows: 0, null_source_type: 0, with_source_type_pct: 0 },
    });
    const ledgerStep = res.steps.find((s) => s.key === 'LEDGER');
    expect(ledgerStep.state).toBe('BLOCKED');
    expect(res.next_step_key).toBe('LEDGER');
  });

  test('ledger with null source_type -> LEDGER is NEEDS_ATTENTION and next_step_key is LEDGER', () => {
    const res = evaluateReadiness({
      cycle: { id: 1, status: 'DRAFT' },
      ledger: { total_rows: 500, null_source_type: 50, with_source_type_pct: 90 },
    });
    const ledgerStep = res.steps.find((s) => s.key === 'LEDGER');
    expect(ledgerStep.state).toBe('NEEDS_ATTENTION');
    expect(res.next_step_key).toBe('LEDGER');
  });

  test('clean ledger, no preflight run -> LEDGER is DONE, next_step_key is PREFLIGHT', () => {
    const res = evaluateReadiness({
      cycle: { id: 1, status: 'DRAFT' },
      ledger: { total_rows: 1000, null_source_type: 0, with_source_type_pct: 100 },
    });
    const ledgerStep = res.steps.find((s) => s.key === 'LEDGER');
    expect(ledgerStep.state).toBe('DONE');
    expect(res.next_step_key).toBe('PREFLIGHT');
  });

  test('preflight with blockers -> PREFLIGHT is NEEDS_ATTENTION, next_step_key is PREFLIGHT', () => {
    const res = evaluateReadiness({
      cycle: {
        id: 1,
        status: 'DRAFT',
        config: {
          runs: {
            preflight: { ok: false, blockers: ['SOME_BLOCKER'] },
          },
        },
      },
      ledger: { total_rows: 1000, null_source_type: 0, with_source_type_pct: 100 },
    });
    const pfStep = res.steps.find((s) => s.key === 'PREFLIGHT');
    expect(pfStep.state).toBe('NEEDS_ATTENTION');
    expect(res.next_step_key).toBe('PREFLIGHT');
  });

  test('preflight ok -> DEMAND is next', () => {
    const res = evaluateReadiness({
      cycle: {
        id: 1,
        status: 'DRAFT',
        config: {
          runs: {
            preflight: { ok: true, blockers: [] },
          },
        },
      },
      ledger: { total_rows: 1000, null_source_type: 0, with_source_type_pct: 100 },
    });
    const pfStep = res.steps.find((s) => s.key === 'PREFLIGHT');
    expect(pfStep.state).toBe('DONE');
    expect(res.next_step_key).toBe('DEMAND');
  });

  test('demand done and current ledger rows differ -> DEMAND is stale', () => {
    const res = evaluateReadiness({
      cycle: {
        id: 1,
        status: 'DRAFT',
        config: {
          runs: {
            preflight: { ok: true },
            demand: { at: '2026-10-01T00:00:00Z', inserted: 10, ledger_rows: 800 },
          },
        },
      },
      ledger: { total_rows: 1000, null_source_type: 0, with_source_type_pct: 100 },
      offerings: { demand_count: 50 },
    });
    const demandStep = res.steps.find((s) => s.key === 'DEMAND');
    expect(demandStep.state).toBe('DONE');
    expect(demandStep.stale).toBe(true);
    expect(demandStep.stale_reason).toMatch(/Course allocation changed/);
  });

  test('copy forward optional when start source is NONE', () => {
    const res = evaluateReadiness({
      cycle: {
        id: 1,
        status: 'DRAFT',
        config: {
          start: { copy_forward: { source: 'NONE' } },
          runs: {
            preflight: { ok: true },
            demand: { at: '2026-10-01T00:00:00Z', inserted: 10, ledger_rows: 1000 },
          },
        },
      },
      ledger: { total_rows: 1000, null_source_type: 0, with_source_type_pct: 100 },
      offerings: { demand_count: 50 },
    });
    const cfStep = res.steps.find((s) => s.key === 'COPY_FORWARD');
    expect(cfStep.state).toBe('OPTIONAL');
    expect(res.next_step_key).toBe('SECTIONING');
  });

  test('copy forward optional when no prior cycle exists and source not FOUNDATION', () => {
    const res = evaluateReadiness({
      cycle: {
        id: 1,
        prior_cycle_id: null,
        status: 'DRAFT',
        config: {
          runs: {
            preflight: { ok: true },
            demand: { at: '2026-10-01T00:00:00Z', inserted: 10, ledger_rows: 1000 },
          },
        },
      },
      ledger: { total_rows: 1000, null_source_type: 0, with_source_type_pct: 100 },
      offerings: { demand_count: 50 },
    });
    const cfStep = res.steps.find((s) => s.key === 'COPY_FORWARD');
    expect(cfStep.state).toBe('OPTIONAL');
  });

  test('sectioning with missing sections -> NEEDS_ATTENTION', () => {
    const res = evaluateReadiness({
      cycle: {
        id: 1,
        status: 'DEMAND_READY',
        config: {
          runs: {
            preflight: { ok: true },
            demand: { at: '2026-10-01T00:00:00Z', inserted: 10, ledger_rows: 1000 },
            copy_forward: { at: '2026-10-01T00:00:00Z' },
          },
        },
      },
      ledger: { total_rows: 1000, null_source_type: 0, with_source_type_pct: 100 },
      offerings: { demand_count: 50, missing_sections_count: 5, needs_resection_count: 0 },
    });
    const secStep = res.steps.find((s) => s.key === 'SECTIONING');
    expect(secStep.state).toBe('NEEDS_ATTENTION');
    expect(res.next_step_key).toBe('SECTIONING');
  });

  test('sectioning done and data quality has unresolved owner -> DATA_QUALITY is NEEDS_ATTENTION', () => {
    const res = evaluateReadiness({
      cycle: {
        id: 1,
        status: 'SECTIONED',
        config: {
          runs: {
            preflight: { ok: true },
            demand: { at: '2026-10-01T00:00:00Z', inserted: 10, ledger_rows: 1000 },
            copy_forward: { at: '2026-10-01T00:00:00Z' },
            sectioning: { at: '2026-10-01T01:00:00Z' },
            validate: { at: '2026-10-01T01:05:00Z', error_rules: [] },
          },
        },
      },
      ledger: { total_rows: 1000, null_source_type: 0, with_source_type_pct: 100 },
      offerings: { demand_count: 50, missing_sections_count: 0, needs_resection_count: 0, owner_unresolved_count: 2 },
    });
    const dqStep = res.steps.find((s) => s.key === 'DATA_QUALITY');
    expect(dqStep.state).toBe('NEEDS_ATTENTION');
    expect(res.next_step_key).toBe('DATA_QUALITY');
  });

  test('clean data quality and cycle in SECTIONED -> OPEN_FACULTY_ENTRY is next', () => {
    const res = evaluateReadiness({
      cycle: {
        id: 1,
        status: 'SECTIONED',
        config: {
          settings_reviewed: true,
          runs: {
            preflight: { ok: true },
            demand: { at: '2026-10-01T00:00:00Z', inserted: 10, ledger_rows: 1000 },
            copy_forward: { at: '2026-10-01T00:00:00Z' },
            sectioning: { at: '2026-10-01T01:00:00Z' },
            validate: { at: '2026-10-01T01:05:00Z', error_rules: [] },
          },
        },
      },
      ledger: { total_rows: 1000, null_source_type: 0, with_source_type_pct: 100 },
      offerings: { demand_count: 50, missing_sections_count: 0, needs_resection_count: 0, owner_unresolved_count: 0 },
    });
    const ofeStep = res.steps.find((s) => s.key === 'OPEN_FACULTY_ENTRY');
    expect(ofeStep.state).toBe('READY');
    expect(res.next_step_key).toBe('OPEN_FACULTY_ENTRY');
  });

  test('in FACULTY_ENTRY with 3/10 submitted -> FACULTY_ENTRY is IN_PROGRESS', () => {
    const res = evaluateReadiness({
      cycle: {
        id: 1,
        status: 'FACULTY_ENTRY',
        config: {
          settings_reviewed: true,
          runs: {
            preflight: { ok: true },
            demand: { at: '2026-10-01T00:00:00Z', inserted: 10, ledger_rows: 1000 },
            copy_forward: { at: '2026-10-01T00:00:00Z' },
            sectioning: { at: '2026-10-01T01:00:00Z' },
            validate: { at: '2026-10-01T01:05:00Z', error_rules: [] },
          },
        },
      },
      ledger: { total_rows: 1000, null_source_type: 0, with_source_type_pct: 100 },
      offerings: { demand_count: 50, missing_sections_count: 0, needs_resection_count: 0, owner_unresolved_count: 0 },
      submissions: { total: 10, submitted: 3, approved: 0, open: 7 },
    });
    const feStep = res.steps.find((s) => s.key === 'FACULTY_ENTRY');
    expect(feStep.state).toBe('IN_PROGRESS');
    expect(feStep.metrics.submitted).toBe(3);
    expect(feStep.metrics.total).toBe(10);
    expect(feStep.metrics.pct).toBe(30);
    expect(res.next_step_key).toBe('FACULTY_ENTRY');
  });

  test('all submissions approved and locked -> LOCK is DONE', () => {
    const res = evaluateReadiness({
      cycle: {
        id: 1,
        status: 'LOCKED',
        config: {
          settings_reviewed: true,
          runs: {
            preflight: { ok: true },
            demand: { at: '2026-10-01T00:00:00Z', inserted: 10, ledger_rows: 1000 },
            copy_forward: { at: '2026-10-01T00:00:00Z' },
            sectioning: { at: '2026-10-01T01:00:00Z' },
            validate: { at: '2026-10-01T01:05:00Z', error_rules: [] },
          },
        },
      },
      ledger: { total_rows: 1000, null_source_type: 0, with_source_type_pct: 100 },
      offerings: { demand_count: 50, missing_sections_count: 0, needs_resection_count: 0, owner_unresolved_count: 0 },
      submissions: { total: 10, submitted: 0, approved: 10, open: 0 },
      hasExport: true,
    });
    const lockStep = res.steps.find((s) => s.key === 'LOCK');
    expect(lockStep.state).toBe('DONE');
    const exportStep = res.steps.find((s) => s.key === 'EXPORT');
    expect(exportStep.state).toBe('DONE');
    expect(res.next_step_key).toBeNull();
  });

  test('baseline cycle -> all steps LOCKED_OUT except EXPORT and next_step_key is null', () => {
    const res = evaluateReadiness({
      cycle: { id: 99, is_baseline: true, status: 'LOCKED' },
      ledger: { total_rows: 1000, null_source_type: 0, with_source_type_pct: 100 },
    });
    expect(res.next_step_key).toBeNull();
    for (const s of res.steps) {
      if (s.key === 'EXPORT') {
        expect(['DONE', 'READY']).toContain(s.state);
      } else {
        expect(s.state).toBe('LOCKED_OUT');
      }
    }
  });

  test('non-admin user has no CTA on ADMIN steps', () => {
    const res = evaluateReadiness({
      cycle: { id: 1, status: 'DRAFT' },
      ledger: { total_rows: 1000, null_source_type: 0, with_source_type_pct: 100 },
      scope: { is_admin: false, roles: ['HOD'], departments: [{ id: 7 }] },
    });
    const ledgerStep = res.steps.find((s) => s.key === 'LEDGER');
    expect(ledgerStep.cta).toBeUndefined();
    const pfStep = res.steps.find((s) => s.key === 'PREFLIGHT');
    expect(pfStep.cta).toBeUndefined();
    const feStep = res.steps.find((s) => s.key === 'FACULTY_ENTRY');
    expect(feStep.cta).toBeDefined(); // HOD allowed
  });
});
