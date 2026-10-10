// server/service/planning/generation/__tests__/summaryBuilder.test.js
'use strict';

const { buildGenerationSummary, buildSourceSummary } = require('../summaryBuilder');
const { PlanCycle, PlanOffering, PlanSection } = require('../../../../models/planning');
const sequelize = require('../../../../config/connection');

describe('summaryBuilder', () => {
  let transaction;
  let testCycle;

  beforeAll(async () => {
    testCycle = await PlanCycle.create({
      academic_year: '2027-28',
      annexure_academic_year: '2027-28',
      status: 'SECTIONED',
      default_capacity: 40,
      min_tail_ratio: 0.75,
      sectioning_strategy: 'FILL_THEN_REBALANCE',
      workload_credits_per_faculty: 12,
      generation_version: 1,
    });
  });

  afterAll(async () => {
    await PlanSection.destroy({ where: { cycle_id: testCycle.id } });
    await PlanOffering.destroy({ where: { cycle_id: testCycle.id } });
    await PlanCycle.destroy({ where: { id: testCycle.id } });
  });

  beforeEach(async () => {
    transaction = await sequelize.transaction();
  });

  afterEach(async () => {
    if (transaction && !transaction.finished) {
      await transaction.rollback();
    }
  });

  describe('buildGenerationSummary', () => {
    it('should return summary with cycle metadata', async () => {
      const summary = await buildGenerationSummary(testCycle.id, { transaction });

      expect(summary).toBeDefined();
      expect(summary.cycle_id).toBe(testCycle.id);
      expect(summary.academic_year).toBe('2027-28');
      expect(summary.status).toBe('SECTIONED');
      expect(summary.generation_version).toBe(1);
      expect(summary.generated_at).toBeDefined();
    });

    it('should include plan snapshot data', async () => {
      const offering = await PlanOffering.create({
        cycle_id: testCycle.id,
        batch: 'UGLE2026',
        semester: 'Sem-3',
        course_code: 'ACCT201',
        course_title: 'Financial Accounting',
        credits: 3,
        demand_count: 100,
        source: 'DEMAND',
        status: 'ACTIVE',
      }, { transaction });

      await PlanSection.create({
        cycle_id: testCycle.id,
        offering_id: offering.id,
        batch: 'UGLE2026',
        semester: 'Sem-3',
        course_code: 'ACCT201',
        seq: 1,
        section_id: 'ACCT201-A',
        capacity: 40,
        enrolled: 0,
        source: 'ENGINE',
        status: 'ACTIVE',
      }, { transaction });

      const summary = await buildGenerationSummary(testCycle.id, { transaction });

      expect(summary.section_rows).toBe(1);
      expect(summary.offerings).toBe(1);
      expect(summary.unique_courses).toBe(1);
      expect(summary.total_credits).toBe(3);
    });

    it('should throw for non-existent cycle', async () => {
      await expect(buildGenerationSummary(99999, { transaction })).rejects.toThrow('Cycle 99999 not found');
    });
  });

  describe('buildSourceSummary', () => {
    it('should return source counts', async () => {
      await PlanOffering.bulkCreate([
        {
          cycle_id: testCycle.id,
          batch: 'UGLE2026',
          semester: 'Sem-3',
          course_code: 'ACCT201',
          course_title: 'Financial Accounting',
          credits: 3,
          demand_count: 100,
          source: 'DEMAND',
          status: 'ACTIVE',
        },
        {
          cycle_id: testCycle.id,
          batch: 'UGLE2026',
          semester: 'Sem-3',
          course_code: 'ACCT202',
          course_title: 'Managerial Accounting',
          credits: 3,
          demand_count: 50,
          source: 'COPY_FORWARD',
          status: 'ACTIVE',
        },
        {
          cycle_id: testCycle.id,
          batch: 'UGLE2026',
          semester: 'Sem-3',
          course_code: 'ACCT203',
          course_title: 'Cost Accounting',
          credits: 3,
          demand_count: 25,
          source: 'MANUAL',
          status: 'ACTIVE',
        },
      ], { transaction });

      const sourceSummary = await buildSourceSummary(testCycle.id, { transaction });

      expect(sourceSummary.demand_offerings).toBe(1);
      expect(sourceSummary.copied_forward_offerings).toBe(1);
      expect(sourceSummary.manual_offerings).toBe(1);
      expect(sourceSummary.xlsx_offerings).toBe(0);
    });

    it('should return all zeros for cycle with no offerings', async () => {
      const sourceSummary = await buildSourceSummary(testCycle.id, { transaction });

      expect(sourceSummary.demand_offerings).toBe(0);
      expect(sourceSummary.copied_forward_offerings).toBe(0);
      expect(sourceSummary.manual_offerings).toBe(0);
      expect(sourceSummary.xlsx_offerings).toBe(0);
    });
  });
});
