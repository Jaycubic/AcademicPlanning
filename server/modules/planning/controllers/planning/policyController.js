// server/controllers/planning/policyController.js
'use strict';

const sequelize = require('../../../../config/connection');
const { PlanCycle, PlanCoursePolicy } = require('../../../../models/planning');
const { logAudit } = require('../../../../service/planning/auditLogger');

const policyController = {
  /**
   * GET /api/planning/cycles/:id/policies
   */
  async getPolicies(req, res) {
    try {
      const cycleId = req.params.id;
      const policies = await PlanCoursePolicy.findAll({
        where: { cycle_id: cycleId },
        order: [['id', 'ASC']],
      });
      return res.json({ data: policies });
    } catch (err) {
      console.error('[policyController.getPolicies]', err);
      return res.status(500).json({ message: 'Failed to fetch course policies', code: 'SERVER_ERROR', details: err.message });
    }
  },

  /**
   * PUT /api/planning/cycles/:id/policies
   * Replace-all in one transaction.
   */
  async replacePolicies(req, res) {
    const t = await sequelize.transaction();
    try {
      const cycleId = req.params.id;
      const cycle = await PlanCycle.findByPk(cycleId, { transaction: t });
      if (!cycle) {
        await t.rollback();
        return res.status(404).json({ message: 'Cycle not found', code: 'CYCLE_NOT_FOUND' });
      }

      if (cycle.status === 'LOCKED') {
        await t.rollback();
        return res.status(409).json({ message: 'Cannot modify policies of a locked cycle', code: 'CYCLE_LOCKED' });
      }

      const { policies = [] } = req.body;
      if (!Array.isArray(policies)) {
        await t.rollback();
        return res.status(400).json({ message: 'policies must be an array', code: 'VALIDATION_ERROR' });
      }

      // Validate each policy
      for (let i = 0; i < policies.length; i++) {
        const p = policies[i];
        const hasScope = (p.batch && String(p.batch).trim()) ||
                         (p.course_code && String(p.course_code).trim()) ||
                         (p.area && String(p.area).trim());
        if (!hasScope) {
          await t.rollback();
          return res.status(400).json({
            message: `Policy at index ${i} must have at least one scope identifier (batch, course_code, or area)`,
            code: 'POLICY_SCOPE_REQUIRED',
          });
        }

        if (p.capacity !== undefined && p.capacity !== null) {
          const cap = Number(p.capacity);
          if (isNaN(cap) || cap < 1 || cap > 1000) {
            await t.rollback();
            return res.status(400).json({
              message: `Policy at index ${i} has invalid capacity (must be between 1 and 1000)`,
              code: 'POLICY_CAPACITY_INVALID',
            });
          }
        }

        if (p.min_tail_ratio !== undefined && p.min_tail_ratio !== null) {
          const ratio = Number(p.min_tail_ratio);
          if (isNaN(ratio) || ratio < 0.10 || ratio > 1.00) {
            await t.rollback();
            return res.status(400).json({
              message: `Policy at index ${i} has invalid min_tail_ratio (must be between 0.10 and 1.00)`,
              code: 'POLICY_RATIO_INVALID',
            });
          }
        }
      }

      // Snapshot before
      const before = await PlanCoursePolicy.findAll({
        where: { cycle_id: cycleId },
        raw: true,
        transaction: t,
      });

      // Replace-all
      await PlanCoursePolicy.destroy({
        where: { cycle_id: cycleId },
        transaction: t,
      });

      const userId = req.user?.userId ? parseInt(req.user.userId, 10) : null;
      const rowsToInsert = policies.map(p => ({
        cycle_id: cycleId,
        batch: p.batch ? String(p.batch).trim() : null,
        course_code: p.course_code ? String(p.course_code).trim().toUpperCase() : null,
        area: p.area ? String(p.area).trim() : null,
        capacity: p.capacity !== undefined && p.capacity !== null ? Number(p.capacity) : null,
        min_tail_ratio: p.min_tail_ratio !== undefined && p.min_tail_ratio !== null ? Number(p.min_tail_ratio) : null,
        notes: p.notes ? String(p.notes).trim() : null,
        created_by: userId,
      }));

      const saved = await PlanCoursePolicy.bulkCreate(rowsToInsert, {
        transaction: t,
        returning: true,
      });

      await t.commit();

      await logAudit({
        cycleId: parseInt(cycleId, 10),
        entity: 'COURSE_POLICY',
        entityId: cycleId,
        action: 'REPLACE_ALL',
        before: { count: before.length, items: before },
        after: { count: saved.length, items: saved.map(s => s.toJSON()) },
        user: req.user,
      });

      return res.json({ data: saved });
    } catch (err) {
      await t.rollback();
      console.error('[policyController.replacePolicies]', err);
      return res.status(500).json({ message: 'Failed to save course policies', code: 'SERVER_ERROR', details: err.message });
    }
  },
};

module.exports = policyController;
