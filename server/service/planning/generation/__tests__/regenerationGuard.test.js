// server/service/planning/generation/__tests__/regenerationGuard.test.js
'use strict';

const {
  RegenerationGuardError,
  assertCanGenerate,
  assertCanRegenerate,
  assertNotLocked,
  canRegenerate,
} = require('../regenerationGuard');
const { PlanCycle } = require('../../../../models/planning');

describe('regenerationGuard', () => {
  let testCycle;

  beforeAll(async () => {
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

  describe('assertCanGenerate', () => {
    it('should allow generation for DRAFT cycle', () => {
      testCycle.status = 'DRAFT';
      expect(() => assertCanGenerate(testCycle)).not.toThrow();
    });

    it('should allow generation for SECTIONED cycle', () => {
      testCycle.status = 'SECTIONED';
      expect(() => assertCanGenerate(testCycle)).not.toThrow();
    });

    it('should throw for null cycle', () => {
      expect(() => assertCanGenerate(null)).toThrow(RegenerationGuardError);
      expect(() => assertCanGenerate(null)).toThrow('CYCLE_NOT_FOUND');
    });

    it('should throw for LOCKED cycle', () => {
      testCycle.status = 'LOCKED';
      expect(() => assertCanGenerate(testCycle)).toThrow(RegenerationGuardError);
      expect(() => assertCanGenerate(testCycle)).toThrow('CYCLE_LOCKED');
    });
  });

  describe('assertCanRegenerate', () => {
    it('should allow regeneration for DRAFT cycle without force', () => {
      testCycle.status = 'DRAFT';
      expect(() => assertCanRegenerate(testCycle, { force: false, actor: {} })).not.toThrow();
    });

    it('should reject regeneration for SECTIONED cycle without force', () => {
      testCycle.status = 'SECTIONED';
      expect(() => assertCanRegenerate(testCycle, { force: false, actor: {} })).toThrow(RegenerationGuardError);
      expect(() => assertCanRegenerate(testCycle, { force: false, actor: {} })).toThrow('CYCLE_ALREADY_GENERATED');
    });

    it('should reject regeneration for SECTIONED cycle with force but non-privileged actor', () => {
      testCycle.status = 'SECTIONED';
      expect(() => assertCanRegenerate(testCycle, { force: true, actor: { role: 'USER' } })).toThrow(RegenerationGuardError);
      expect(() => assertCanRegenerate(testCycle, { force: true, actor: { role: 'USER' } })).toThrow('INSUFFICIENT_PERMISSIONS');
    });

    it('should allow regeneration for SECTIONED cycle with force and privileged actor', () => {
      testCycle.status = 'SECTIONED';
      expect(() => assertCanRegenerate(testCycle, { force: true, actor: { role: 'ADMIN' } })).not.toThrow();
      expect(() => assertCanRegenerate(testCycle, { force: true, actor: { role: 'DEAN' } })).not.toThrow();
      expect(() => assertCanRegenerate(testCycle, { force: true, actor: { role: 'HOD' } })).not.toThrow();
    });

    it('should reject regeneration for FACULTY_ENTRY cycle without force', () => {
      testCycle.status = 'FACULTY_ENTRY';
      expect(() => assertCanRegenerate(testCycle, { force: false, actor: {} })).toThrow(RegenerationGuardError);
    });

    it('should allow regeneration for FACULTY_ENTRY cycle with force and privileged actor', () => {
      testCycle.status = 'FACULTY_ENTRY';
      expect(() => assertCanRegenerate(testCycle, { force: true, actor: { role: 'ADMIN' } })).not.toThrow();
    });

    it('should reject regeneration for UNDER_REVIEW cycle', () => {
      testCycle.status = 'UNDER_REVIEW';
      expect(() => assertCanRegenerate(testCycle, { force: true, actor: { role: 'ADMIN' } })).toThrow(RegenerationGuardError);
      expect(() => assertCanRegenerate(testCycle, { force: true, actor: { role: 'ADMIN' } })).toThrow('CYCLE_LOCKED_OR_UNDER_REVIEW');
    });

    it('should throw for null cycle', () => {
      expect(() => assertCanRegenerate(null, { force: false, actor: {} })).toThrow(RegenerationGuardError);
      expect(() => assertCanRegenerate(null, { force: false, actor: {} })).toThrow('CYCLE_NOT_FOUND');
    });
  });

  describe('assertNotLocked', () => {
    it('should allow non-locked cycle', () => {
      testCycle.status = 'DRAFT';
      expect(() => assertNotLocked(testCycle)).not.toThrow();
    });

    it('should throw for LOCKED cycle', () => {
      testCycle.status = 'LOCKED';
      expect(() => assertNotLocked(testCycle)).toThrow(RegenerationGuardError);
      expect(() => assertNotLocked(testCycle)).toThrow('CYCLE_LOCKED');
    });
  });

  describe('canRegenerate', () => {
    it('should return true for DRAFT cycle', () => {
      testCycle.status = 'DRAFT';
      expect(canRegenerate(testCycle, { force: false, actor: {} })).toBe(true);
    });

    it('should return false for SECTIONED cycle without force', () => {
      testCycle.status = 'SECTIONED';
      expect(canRegenerate(testCycle, { force: false, actor: {} })).toBe(false);
    });

    it('should return false for SECTIONED cycle with force but non-privileged actor', () => {
      testCycle.status = 'SECTIONED';
      expect(canRegenerate(testCycle, { force: true, actor: { role: 'USER' } })).toBe(false);
    });

    it('should return true for SECTIONED cycle with force and privileged actor', () => {
      testCycle.status = 'SECTIONED';
      expect(canRegenerate(testCycle, { force: true, actor: { role: 'ADMIN' } })).toBe(true);
    });

    it('should return false for UNDER_REVIEW cycle', () => {
      testCycle.status = 'UNDER_REVIEW';
      expect(canRegenerate(testCycle, { force: true, actor: { role: 'ADMIN' } })).toBe(false);
    });
  });
});
