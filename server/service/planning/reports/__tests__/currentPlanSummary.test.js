// server/service/planning/reports/__tests__/currentPlanSummary.test.js
'use strict';

const {
  getCurrentPlanSummary,
  getSchoolSummary,
  getDepartmentSummary,
  getUniqueCourseSummary,
  getGenerationSourceSummary,
} = require('../currentPlanSummary');
const { PlanCycle, PlanOffering, PlanSection } = require('../../../../models/planning');
const sequelize = require('../../../../config/connection');

describe('currentPlanSummary', () => {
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

  describe('getCurrentPlanSummary', () => {
    it('should return empty summary for cycle with no data', async () => {
      const summary = await getCurrentPlanSummary(testCycle.id, { transaction });

      expect(summary).toBeDefined();
      expect(summary.academic_year).toBe('2027-28');
      expect(summary.section_rows).toBe(0);
      expect(summary.offerings).toBe(0);
      expect(summary.unique_courses).toBe(0);
      expect(summary.total_credits).toBe(0);
      expect(summary.active_sections).toBe(0);
      expect(summary.cancelled_sections).toBe(0);
      expect(summary.faculty_assigned).toBe(0);
      expect(summary.faculty_unassigned).toBe(0);
    });

    it('should return summary with data matching golden reference', async () => {
      // Create test data matching golden reference structure
      await PlanOffering.bulkCreate([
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
          status: 'ACTIVE',
        },
        {
          cycle_id: testCycle.id,
          batch: 'UGLE2026',
          semester: 'Sem-3',
          course_code: 'ACCT202',
          course_title: 'Managerial Accounting',
          credits: 3,
          area: 'Accounting',
          department: 'Accounting',
          school: 'Business',
          demand_count: 75,
          source: 'COPY_FORWARD',
          status: 'ACTIVE',
        },
      ], { transaction });

      await PlanSection.bulkCreate([
        {
          cycle_id: testCycle.id,
          offering_id: 1, // Will be updated after creation
          batch: 'UGLE2026',
          semester: 'Sem-3',
          course_code: 'ACCT201',
          seq: 1,
          section_id: 'ACCT201-A',
          capacity: 40,
          enrolled: 35,
          source: 'ENGINE',
          status: 'ACTIVE',
        },
        {
          cycle_id: testCycle.id,
          offering_id: 1,
          batch: 'UGLE2026',
          semester: 'Sem-3',
          course_code: 'ACCT201',
          seq: 2,
          section_id: 'ACCT201-B',
          capacity: 40,
          enrolled: 30,
          source: 'ENGINE',
          status: 'ACTIVE',
        },
        {
          cycle_id: testCycle.id,
          offering_id: 2,
          batch: 'UGLE2026',
          semester: 'Sem-3',
          course_code: 'ACCT202',
          seq: 1,
          section_id: 'ACCT202-A',
          capacity: 40,
          enrolled: 38,
          source: 'COPY_FORWARD',
          status: 'ACTIVE',
        },
        {
          cycle_id: testCycle.id,
          offering_id: 2,
          batch: 'UGLE2026',
          semester: 'Sem-3',
          course_code: 'ACCT202',
          seq: 2,
          section_id: null, // Missing section ID
          capacity: 35,
          enrolled: 37,
          source: 'COPY_FORWARD',
          status: 'ACTIVE',
        },
      ], { transaction });

      // Update offering IDs in sections
      const offerings = await PlanOffering.findAll({
        where: { cycle_id: testCycle.id },
        transaction,
      });
      const sections = await PlanSection.findAll({
        where: { cycle_id: testCycle.id },
        transaction,
      });

      for (const section of sections) {
        const offering = offerings.find(o => o.course_code === section.course_code);
        if (offering) {
          section.offering_id = offering.id;
          await section.save({ transaction });
        }
      }

      const summary = await getCurrentPlanSummary(testCycle.id, { transaction });

      expect(summary.section_rows).toBe(4);
      expect(summary.offerings).toBe(2);
      expect(summary.unique_courses).toBe(2);
      expect(summary.total_credits).toBe(12); // 4 sections * 3 credits
      expect(summary.active_sections).toBe(4);
      expect(summary.cancelled_sections).toBe(0);
      expect(summary.capacity_total).toBe(155);
      expect(summary.enrolled_total).toBe(140);
      expect(summary.missing_section_id).toBe(1);
    });

    it('should throw for non-existent cycle', async () => {
      await expect(getCurrentPlanSummary(99999, { transaction })).rejects.toThrow('Cycle 99999 not found');
    });
  });

  describe('getSchoolSummary', () => {
    it('should return school-level summary', async () => {
      await PlanOffering.bulkCreate([
        {
          cycle_id: testCycle.id,
          batch: 'UGLE2026',
          semester: 'Sem-3',
          course_code: 'ACCT201',
          course_title: 'Financial Accounting',
          credits: 3,
          department: 'Accounting',
          school: 'Business',
          demand_count: 100,
          source: 'DEMAND',
          status: 'ACTIVE',
        },
        {
          cycle_id: testCycle.id,
          batch: 'UGLE2026',
          semester: 'Sem-3',
          course_code: 'CS101',
          course_title: 'Introduction to Computing',
          credits: 4,
          department: 'Computer Science',
          school: 'Computing and Data Sciences',
          demand_count: 75,
          source: 'DEMAND',
          status: 'ACTIVE',
        },
      ], { transaction });

      await PlanSection.bulkCreate([
        {
          cycle_id: testCycle.id,
          offering_id: 1,
          batch: 'UGLE2026',
          semester: 'Sem-3',
          course_code: 'ACCT201',
          seq: 1,
          section_id: 'ACCT201-A',
          capacity: 40,
          source: 'ENGINE',
          status: 'ACTIVE',
        },
        {
          cycle_id: testCycle.id,
          offering_id: 2,
          batch: 'UGLE2026',
          semester: 'Sem-3',
          course_code: 'CS101',
          seq: 1,
          section_id: 'CS101-A',
          capacity: 40,
          source: 'ENGINE',
          status: 'ACTIVE',
        },
      ], { transaction });

      // Update offering IDs
      const offerings = await PlanOffering.findAll({
        where: { cycle_id: testCycle.id },
        transaction,
      });
      const sections = await PlanSection.findAll({
        where: { cycle_id: testCycle.id },
        transaction,
      });

      for (const section of sections) {
        const offering = offerings.find(o => o.course_code === section.course_code);
        if (offering) {
          section.offering_id = offering.id;
          await section.save({ transaction });
        }
      }

      const schoolSummary = await getSchoolSummary(testCycle.id, { transaction });

      expect(schoolSummary).toHaveLength(2);
      expect(schoolSummary[0].school).toBe('Business');
      expect(schoolSummary[0].section_rows).toBe(1);
      expect(schoolSummary[0].credits).toBe(3);
      expect(schoolSummary[1].school).toBe('Computing and Data Sciences');
      expect(schoolSummary[1].section_rows).toBe(1);
      expect(schoolSummary[1].credits).toBe(4);
    });
  });

  describe('getDepartmentSummary', () => {
    it('should return department-level summary', async () => {
      await PlanOffering.create({
        cycle_id: testCycle.id,
        batch: 'UGLE2026',
        semester: 'Sem-3',
        course_code: 'ACCT201',
        course_title: 'Financial Accounting',
        credits: 3,
        department: 'Accounting',
        school: 'Business',
        demand_count: 100,
        source: 'DEMAND',
        status: 'ACTIVE',
      }, { transaction });

      await PlanSection.create({
        cycle_id: testCycle.id,
        offering_id: 1,
        batch: 'UGLE2026',
        semester: 'Sem-3',
        course_code: 'ACCT201',
        seq: 1,
        section_id: 'ACCT201-A',
        capacity: 40,
        source: 'ENGINE',
        status: 'ACTIVE',
      }, { transaction });

      const offerings = await PlanOffering.findAll({
        where: { cycle_id: testCycle.id },
        transaction,
      });
      const sections = await PlanSection.findAll({
        where: { cycle_id: testCycle.id },
        transaction,
      });

      for (const section of sections) {
        const offering = offerings.find(o => o.course_code === section.course_code);
        if (offering) {
          section.offering_id = offering.id;
          await section.save({ transaction });
        }
      }

      const deptSummary = await getDepartmentSummary(testCycle.id, { transaction });

      expect(deptSummary).toHaveLength(1);
      expect(deptSummary[0].department).toBe('Accounting');
      expect(deptSummary[0].section_rows).toBe(1);
      expect(deptSummary[0].credits).toBe(3);
    });
  });

  describe('getUniqueCourseSummary', () => {
    it('should return unique courses by course_code', async () => {
      await PlanOffering.bulkCreate([
        {
          cycle_id: testCycle.id,
          batch: 'UGLE2026',
          semester: 'Sem-3',
          course_code: 'ACCT201',
          course_title: 'Financial Accounting',
          credits: 3,
          department: 'Accounting',
          school: 'Business',
          demand_count: 100,
          source: 'DEMAND',
          status: 'ACTIVE',
        },
        {
          cycle_id: testCycle.id,
          batch: 'UGLE2026',
          semester: 'Sem-4',
          course_code: 'ACCT201',
          course_title: 'Financial Accounting',
          credits: 3,
          department: 'Accounting',
          school: 'Business',
          demand_count: 75,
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
          department: 'Accounting',
          school: 'Business',
          demand_count: 50,
          source: 'DEMAND',
          status: 'ACTIVE',
        },
      ], { transaction });

      const uniqueCourses = await getUniqueCourseSummary(testCycle.id, { transaction });

      expect(uniqueCourses).toHaveLength(2); // ACCT201 appears twice but is one unique course
      expect(uniqueCourses[0].course_code).toBe('ACCT201');
      expect(uniqueCourses[1].course_code).toBe('ACCT202');
    });
  });

  describe('getGenerationSourceSummary', () => {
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

      const sourceSummary = await getGenerationSourceSummary(testCycle.id);

      expect(sourceSummary.DEMAND).toBe(1);
      expect(sourceSummary.COPY_FORWARD).toBe(1);
      expect(sourceSummary.MANUAL).toBe(1);
      expect(sourceSummary.XLSX).toBe(0);
    });
  });
});
