// server/service/planning/guide/__tests__/startContext.test.js
'use strict';

const { getStartContext } = require('../startContext');
const { PlanCycle } = require('../../../../models/planning');
const sequelize = require('../../../../config/connection');

jest.mock('../../../../models/planning', () => ({
  PlanCycle: {
    findAll: jest.fn(),
  },
}));

jest.mock('../../../../config/connection', () => ({
  query: jest.fn(),
}));

describe('startContext', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('suggests newest ledger year without a cycle for admin', async () => {
    PlanCycle.findAll.mockResolvedValue([
      { id: 1, academic_year: 'AY 2026-27', annexure_academic_year: '2026-27', status: 'LOCKED', is_baseline: false },
    ]);

    sequelize.query.mockImplementation((sql) => {
      if (sql.includes('GROUP BY academic_year\n       ORDER BY academic_year DESC')) {
        return Promise.resolve([
          { academic_year: '2027-28', rows: '1000', students: '200', with_source_type: '1000', null_source_type: '0' },
          { academic_year: '2026-27', rows: '800', students: '180', with_source_type: '800', null_source_type: '0' },
        ]);
      }
      if (sql.includes('ARRAY_AGG(DISTINCT batch')) {
        return Promise.resolve([
          { academic_year: '2027-28', batches: ['UGLE2026', 'UGLE2027'] },
        ]);
      }
      if (sql.includes('criteria')) {
        return Promise.resolve([{ academic_year: '2027-28', enabled: true }]);
      }
      return Promise.resolve([]);
    });

    const res = await getStartContext({
      user: { role: 'admin' },
      scope: { is_admin: true },
    });

    expect(res.suggested).toBeDefined();
    expect(res.suggested.academic_year).toBe('AY 2027-28');
    expect(res.suggested.annexure_academic_year).toBe('2027-28');
    expect(res.suggested.prior_cycle_id).toBe(1);
    expect(res.blockers).toEqual([]);
    expect(res.ledger_years[0].batches).toEqual(['UGLE2026', 'UGLE2027']);
  });

  test('non-admin receives suggested: null and no batch lists', async () => {
    PlanCycle.findAll.mockResolvedValue([]);
    sequelize.query.mockResolvedValue([
      { academic_year: '2027-28', rows: '1000', students: '200', with_source_type: '1000', null_source_type: '0' },
    ]);

    const res = await getStartContext({
      user: { role: 'Faculty' },
      scope: { is_admin: false },
    });

    expect(res.suggested).toBeNull();
    expect(res.ledger_years[0].batches).toBeUndefined();
    expect(res.my.is_admin).toBe(false);
  });

  test('returns NO_LEDGER blocker when no ledger records exist', async () => {
    PlanCycle.findAll.mockResolvedValue([]);
    sequelize.query.mockResolvedValue([]);

    const res = await getStartContext({
      user: { role: 'admin' },
      scope: { is_admin: true },
    });

    expect(res.blockers.some((b) => b.code === 'NO_LEDGER')).toBe(true);
    expect(res.suggested).toBeNull();
  });

  test('returns LEDGER_NO_SOURCE_TYPE blocker when newest year has null source_type', async () => {
    PlanCycle.findAll.mockResolvedValue([]);
    sequelize.query.mockImplementation((sql) => {
      if (sql.includes('GROUP BY academic_year\n       ORDER BY academic_year DESC')) {
        return Promise.resolve([
          { academic_year: '2027-28', rows: '1000', students: '200', with_source_type: '800', null_source_type: '200' },
        ]);
      }
      return Promise.resolve([]);
    });

    const res = await getStartContext({
      user: { role: 'admin' },
      scope: { is_admin: true },
    });

    expect(res.blockers.some((b) => b.code === 'LEDGER_NO_SOURCE_TYPE')).toBe(true);
  });

  test('v2 context reads only cycle-scoped allocations', async () => {
    PlanCycle.findAll.mockResolvedValue([
      { id: 2, academic_year: 'AY 2027-28', annexure_academic_year: '2027-28', workflow_version: 2, status: 'DRAFT', is_baseline: false },
    ]);
    sequelize.query.mockImplementation((sql) => {
      if (sql.includes('plan_allocation')) {
        return Promise.resolve([
          { academic_year: 'AY 2027-28', rows: '10', students: '8', with_source_type: '10', null_source_type: '0' },
        ]);
      }
      return Promise.resolve([]);
    });

    const res = await getStartContext({
      user: { role: 'admin' },
      scope: { is_admin: true },
      workflowVersion: 2,
    });

    const ledgerQueries = sequelize.query.mock.calls
      .map(([sql]) => sql)
      .filter((sql) => !sql.includes('criteria'));
    expect(ledgerQueries).toHaveLength(2);
    expect(ledgerQueries.every((sql) => sql.includes('plan_allocation'))).toBe(true);
    expect(ledgerQueries.some((sql) => sql.includes('annexurestudentcourses'))).toBe(false);
    expect(res.ledger_years[0].academic_year).toBe('AY 2027-28');
  });
});
