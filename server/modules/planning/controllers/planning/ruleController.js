// server/controllers/planning/ruleController.js
'use strict';

const sequelize = require('../../../../config/connection');
const { PlanSectionIdRule } = require('../../../../models/planning');
const { logAudit } = require('../../../../service/planning/auditLogger');

const ruleController = {
  /**
   * GET /api/planning/section-id-rules
   */
  async getRules(req, res) {
    try {
      const rules = await PlanSectionIdRule.findAll({
        order: [['priority', 'ASC']],
      });
      return res.json({ data: rules });
    } catch (err) {
      console.error('[ruleController.getRules]', err);
      return res.status(500).json({ message: 'Failed to fetch section ID rules', code: 'SERVER_ERROR', details: err.message });
    }
  },

  /**
   * PUT /api/planning/section-id-rules
   * Replace-all in one transaction.
   */
  async replaceRules(req, res) {
    const t = await sequelize.transaction();
    try {
      const { rules = [] } = req.body;
      if (!Array.isArray(rules)) {
        await t.rollback();
        return res.status(400).json({ message: 'rules must be an array', code: 'VALIDATION_ERROR' });
      }

      // Validate each rule
      for (let i = 0; i < rules.length; i++) {
        const r = rules[i];
        if (!r.batch_regex) {
          await t.rollback();
          return res.status(400).json({
            message: `Rule at index ${i} is missing batch_regex`,
            code: 'VALIDATION_ERROR',
          });
        }

        try {
          new RegExp(r.batch_regex);
        } catch (e) {
          await t.rollback();
          return res.status(400).json({
            message: `Rule at index ${i} has invalid batch_regex: ${e.message}`,
            code: 'RULE_REGEX_INVALID',
          });
        }

        if (r.unit_regex) {
          try {
            new RegExp(r.unit_regex);
          } catch (e) {
            await t.rollback();
            return res.status(400).json({
              message: `Rule at index ${i} has invalid unit_regex: ${e.message}`,
              code: 'RULE_REGEX_INVALID',
            });
          }
        }

        if (!['FROM_SEMESTER', 'FIXED'].includes(r.number_mode)) {
          await t.rollback();
          return res.status(400).json({
            message: `Rule at index ${i} has invalid number_mode (must be FROM_SEMESTER or FIXED)`,
            code: 'VALIDATION_ERROR',
          });
        }

        if (r.number_mode === 'FIXED') {
          if (r.fixed_number === undefined || r.fixed_number === null || isNaN(Number(r.fixed_number))) {
            await t.rollback();
            return res.status(400).json({
              message: `Rule at index ${i} has number_mode FIXED but missing fixed_number`,
              code: 'VALIDATION_ERROR',
            });
          }
        }
      }

      const before = await PlanSectionIdRule.findAll({ raw: true, transaction: t });

      await PlanSectionIdRule.destroy({ where: {}, transaction: t });

      const rowsToInsert = rules.map((r, idx) => ({
        priority: r.priority !== undefined && r.priority !== null ? Number(r.priority) : (idx + 1) * 10,
        batch_regex: String(r.batch_regex).trim(),
        unit_regex: r.unit_regex ? String(r.unit_regex).trim() : '.*',
        program_prefix: String(r.program_prefix || '').trim(),
        unit_token: String(r.unit_token || '').trim(),
        number_mode: r.number_mode,
        fixed_number: r.number_mode === 'FIXED' ? Number(r.fixed_number) : null,
        enabled: r.enabled !== undefined ? Boolean(r.enabled) : true,
        notes: r.notes ? String(r.notes).trim() : null,
      }));

      const saved = await PlanSectionIdRule.bulkCreate(rowsToInsert, {
        transaction: t,
        returning: true,
      });

      await t.commit();

      await logAudit({
        cycleId: null,
        entity: 'SECTION_ID_RULE',
        entityId: 'ALL',
        action: 'REPLACE_ALL',
        before: { count: before.length, items: before },
        after: { count: saved.length, items: saved.map(s => s.toJSON()) },
        user: req.user,
      });

      return res.json({ data: saved });
    } catch (err) {
      await t.rollback();
      console.error('[ruleController.replaceRules]', err);
      return res.status(500).json({ message: 'Failed to save section ID rules', code: 'SERVER_ERROR', details: err.message });
    }
  },
};

module.exports = ruleController;
