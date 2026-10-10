// server/service/planning/generation/__tests__/planSnapshot.test.js
'use strict';

const { buildPlanSnapshot } = require('../planSnapshot');
const { PlanCycle, PlanOffering, PlanSection } = require('../../../../models/planning');
const sequelize = require('../../../../config/connection');

describe('planSnapshot', () => {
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

  describe('buildPlanSnapshot', () => {
    it('should return empty snapshot for cycle with no data', async () => {
      const snapshot = await buildPlanSnapshot(testCycle.id, { transaction });

      expect(snapshot).toBeDefined();
      expect(snapshot.section_rows).toBe(0);
      expect(snapshot.offerings).toBe(0);
      expect(snapshot.unique_courses).toBe(0);
      expect(snapshot.total_credits).toBe(0);
      expect(snapshot.faculty_assigned).toBe(0);
      expect(snapshot.source_counts).toEqual({
        DEMAND: 0,
        COPY_FORWARD: 0,
        MANUAL: 0,
        XLSX: 0,
      });
    });

    it('should build snapshot with data', async () => {
      // Create test offerings and sections
      const offering1 = await PlanOffering.create({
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

      const offering2 = await PlanOffering.create({
        cycle_id: testCycle.id,
        batch: 'UGLE2026',
        semester: 'Sem-3',
        course_code: 'ACCT202',
        course_title: 'Managerial Accounting',
        credits: 3,
        demand_count: 50,
        source: 'COPY_FORWARD',
        status: 'ACTIVE',
      }, { transaction });

      await PlanSection.bulkCreate([
        {
          cycle_id: testCycle.id,
          offering_id: offering1.id,
          batch: 'UGLE2026',
          semester: 'Sem-3',
          course_code: 'ACCT201',
          seq: 1,
          section_id: 'ACCT201-A',
          capacity: 40,
          enrolled: 0,
          source: 'ENGINE',
          status: 'ACTIVE',
        },
        {
          cycle_id: testCycle.id,
          offering_id: offering1.id,
          batch: 'UGLE2026',
          semester: 'Sem-3',
          course_code: 'ACCT201',
          seq: 2,
          section_id: 'ACCT201-B',
          capacity: 40,
          enrolled: 0,
          source: 'ENGINE',
          status: 'ACTIVE',
        },
        {
          cycle_id: testCycle.id,
          offering_id: offering2.id,
          batch: 'UGLE2026',
          semester: 'Sem-3',
          course_code: 'ACCT202',
          seq: 1,
          section_id: 'ACCT202-A',
          capacity: 30,
          enrolled: 0,
          source: 'COPY_FORWARD',
          status: 'ACTIVE',
        },
      ], { transaction });

      const snapshot = await buildPlanSnapshot(testCycle.id, { transaction });

      expect(snapshot.section_rows).toBe(3);
      expect(snapshot.offerings).toBe(2);
      expect(snapshot.unique_courses).toBe(2);
      expect(snapshot.total_credits).toBe(9); // 3 sections * 3 credits
      expect(snapshot.faculty_assigned).toBe(0);
      expect(snapshot.source_counts.DEMAND).toBe(1);
      expect(snapshot.source_counts.COPY_FORWARD).toBe(1);
    });

    it('should count only ACTIVE sections', async () => {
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

      await PlanSection.bulkCreate([
        {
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
        },
        {
          cycle_id: testCycle.id,
          offering_id: offering.id,
          batch: 'UGLE2026',
          semester: 'Sem-3',
          course_code: 'ACCT201',
          seq: 2,
          section_id: 'ACCT201-B',
          capacity: 40,
          enrolled: 0,
          source: 'ENGINE',
          status: 'CANCELLED',
        },
      ], { transaction });

      const snapshot = await buildPlanSnapshot(testCycle.id, { transaction });

      expect(snapshot.section_rows).toBe(1); // Only ACTIVE sections
    });
  });
});
