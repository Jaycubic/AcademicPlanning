// server/service/planning/generation/__tests__/planPersister.test.js
'use strict';

const { persistPlanIR, replaceGeneratedPlan, markCycleGenerated } = require('../planPersister');
const { PlanCycle, PlanOffering, PlanSection } = require('../../../../models/planning');
const sequelize = require('../../../../config/connection');

describe('planPersister', () => {
  let transaction;
  let testCycle;

  beforeAll(async () => {
    // Create a test cycle
    testCycle = await PlanCycle.create({
      academic_year: '2027-28',
      annexure_academic_year: '2027-28',
      status: 'DRAFT',
      default_capacity: 40,
      min_tail_ratio: 0.75,
      sectioning_strategy: 'FILL_THEN_REBALANCE',
      workload_credits_per_faculty: 12,
    });
  });

  afterAll(async () => {
    await PlanCycle.destroy({ where: { id: testCycle.id } });
  });

  beforeEach(async () => {
    transaction = await sequelize.transaction();
  });

  afterEach(async () => {
    if (transaction && !transaction.finished) {
      await transaction.rollback();
    }
    // Clean up any test data
    await PlanSection.destroy({ where: { cycle_id: testCycle.id } });
    await PlanOffering.destroy({ where: { cycle_id: testCycle.id } });
  });

  describe('persistPlanIR', () => {
    it('should persist a generated plan for a DRAFT cycle', async () => {
      const plan = {
        offerings: [
          {
            cycle_id: testCycle.id,
            batch: 'UGLE2026',
            semester: 'Sem-3',
            course_code: 'ACCT201',
            course_title: 'Financial Accounting',
            credits: 3,
            area: 'Accounting',
            department: 'Accounting',
            school: 'Business',
            demand_count: 100,
            source: 'DEMAND',
            sections: [
              {
                seq: 1,
                section_id: 'ACCT201-A',
                section_letters: 'A',
                capacity: 40,
                enrolled: 0,
                source: 'ENGINE',
              },
              {
                seq: 2,
                section_id: 'ACCT201-B',
                section_letters: 'B',
                capacity: 40,
                enrolled: 0,
                source: 'ENGINE',
              },
            ],
          },
        ],
      };

      const context = {
        cycle: testCycle,
        actor: { userId: 1, username: 'testuser' },
      };

      const result = await persistPlanIR({ plan, context, transaction });

      expect(result).toBeDefined();
      expect(result.offerings).toBe(1);
      expect(result.sections).toBe(2);

      // Verify data was persisted
      const offerings = await PlanOffering.findAll({
        where: { cycle_id: testCycle.id },
        transaction,
      });
      expect(offerings.length).toBe(1);

      const sections = await PlanSection.findAll({
        where: { cycle_id: testCycle.id },
        transaction,
      });
      expect(sections.length).toBe(2);
    });

    it('should handle empty plan if explicitly allowed', async () => {
      const plan = { offerings: [] };
      const context = { cycle: testCycle, actor: { userId: 1, username: 'testuser' } };

      const result = await persistPlanIR({ plan, context, transaction });

      expect(result.offerings).toBe(0);
      expect(result.sections).toBe(0);
    });
  });

  describe('replaceGeneratedPlan', () => {
    it('should replace existing plan and increment generation version', async () => {
      // Set cycle to SECTIONED
      testCycle.status = 'SECTIONED';
      testCycle.generation_version = 1;
      await testCycle.save({ transaction });

      // Create initial plan
      const initialPlan = {
        offerings: [
          {
            cycle_id: testCycle.id,
            batch: 'UGLE2026',
            semester: 'Sem-3',
            course_code: 'ACCT201',
            course_title: 'Financial Accounting',
            credits: 3,
            demand_count: 50,
            source: 'DEMAND',
            sections: [{ seq: 1, section_id: 'ACCT201-A', capacity: 40, source: 'ENGINE' }],
          },
        ],
      };

      await persistPlanIR({
        plan: initialPlan,
        context: { cycle: testCycle, actor: { userId: 1, username: 'testuser' } },
        transaction,
      });

      // Replace with new plan
      const newPlan = {
        offerings: [
          {
            cycle_id: testCycle.id,
            batch: 'UGLE2026',
            semester: 'Sem-3',
            course_code: 'ACCT202',
            course_title: 'Managerial Accounting',
            credits: 3,
            demand_count: 75,
            source: 'DEMAND',
            sections: [
              { seq: 1, section_id: 'ACCT202-A', capacity: 40, source: 'ENGINE' },
              { seq: 2, section_id: 'ACCT202-B', capacity: 35, source: 'ENGINE' },
            ],
          },
        ],
      };

      const result = await replaceGeneratedPlan({
        cycleId: testCycle.id,
        plan: newPlan,
        context: { cycle: testCycle, actor: { userId: 1, username: 'testuser' } },
        transaction,
      });

      expect(result.offerings).toBe(1);
      expect(result.sections).toBe(2);

      // Verify old data was removed
      const oldOfferings = await PlanOffering.findAll({
        where: { cycle_id: testCycle.id, course_code: 'ACCT201' },
        transaction,
      });
      expect(oldOfferings.length).toBe(0);

      // Verify new data exists
      const newOfferings = await PlanOffering.findAll({
        where: { cycle_id: testCycle.id, course_code: 'ACCT202' },
        transaction,
      });
      expect(newOfferings.length).toBe(1);

      // Generation version should be incremented
      const updatedCycle = await PlanCycle.findByPk(testCycle.id, { transaction });
      expect(updatedCycle.generation_version).toBe(2);
    });
  });

  describe('markCycleGenerated', () => {
    it('should increment generation version', async () => {
      testCycle.generation_version = 0;
      await testCycle.save({ transaction });

      await markCycleGenerated({
        cycleId: testCycle.id,
        summary: { offerings: 1 },
        transaction,
      });

      const updatedCycle = await PlanCycle.findByPk(testCycle.id, { transaction });
      expect(updatedCycle.generation_version).toBe(1);
    });
  });

  describe('transaction rollback', () => {
    it('should rollback on error', async () => {
      const plan = {
        offerings: [
          {
            cycle_id: testCycle.id,
            batch: 'UGLE2026',
            semester: 'Sem-3',
            course_code: 'ACCT201',
            course_title: 'Financial Accounting',
            credits: 3,
            demand_count: 100,
            source: 'DEMAND',
            sections: [{ seq: 1, section_id: 'ACCT201-A', capacity: 40, source: 'ENGINE' }],
          },
        ],
      };

      const context = { cycle: testCycle, actor: { userId: 1, username: 'testuser' } };

      await persistPlanIR({ plan, context, transaction });

      // Rollback transaction
      await transaction.rollback();

      // Verify data was rolled back
      const offerings = await PlanOffering.findAll({
        where: { cycle_id: testCycle.id },
      });
      expect(offerings.length).toBe(0);
    });
  });
});
