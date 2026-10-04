// server/controllers/planning/cycleController.js
'use strict';

const axios = require('axios');
const sequelize = require('../../config/connection');
const {
  PlanCycle,
  PlanOffering,
  PlanSection,
  PlanSubmission,
} = require('../../models/planning');
const Department = require('../../models/Department');
const Area = require('../../models/Area');
const { DEFAULT_CONFIG, validateConfig } = require('../../service/planning/planningConfig');
const { logAudit } = require('../../service/planning/auditLogger');

// Legal cycle status transitions
const TRANSITIONS = {
  DRAFT: ['DEMAND_READY'],
  DEMAND_READY: ['SECTIONED', 'DRAFT'],
  SECTIONED: ['FACULTY_ENTRY', 'DEMAND_READY'],
  FACULTY_ENTRY: ['UNDER_REVIEW'],
  UNDER_REVIEW: ['LOCKED', 'FACULTY_ENTRY'],
  LOCKED: ['UNDER_REVIEW'],
};

const BACKWARD_MOVES = new Set([
  'DEMAND_READY->DRAFT',
  'SECTIONED->DEMAND_READY',
  'UNDER_REVIEW->FACULTY_ENTRY',
  'LOCKED->UNDER_REVIEW',
]);

const cycleController = {
  /**
   * GET /api/planning/cycles
   * Lists all cycles, newest first, with summary counts.
   */
  async listCycles(req, res) {
    try {
      const cycles = await PlanCycle.findAll({
        order: [['id', 'DESC']],
      });

      // Augment each cycle with offerings, sections, and submitted departments counts
      const enriched = await Promise.all(
        cycles.map(async (cycle) => {
          const cycleJson = cycle.toJSON();

          const [offeringsCount, sectionsCount, submissions] = await Promise.all([
            PlanOffering.count({ where: { cycle_id: cycle.id } }),
            PlanSection.count({ where: { cycle_id: cycle.id } }),
            PlanSubmission.findAll({
              where: { cycle_id: cycle.id },
              attributes: ['status'],
              raw: true,
            }),
          ]);

          const submittedCount = submissions.filter(
            s => s.status === 'SUBMITTED' || s.status === 'APPROVED'
          ).length;

          return {
            ...cycleJson,
            counts: {
              offerings: offeringsCount,
              sections: sectionsCount,
              departments_total: submissions.length,
              departments_submitted: submittedCount,
            },
          };
        })
      );

      return res.json({ data: enriched });
    } catch (err) {
      console.error('[cycleController.listCycles]', err);
      return res.status(500).json({ message: 'Failed to list planning cycles', code: 'SERVER_ERROR', details: err.message });
    }
  },

  /**
   * POST /api/planning/cycles
   * Creates a new planning cycle. Auto-creates plan_submission rows for departments with >= 1 area.
   */
  async createCycle(req, res) {
    const t = await sequelize.transaction();
    try {
      const {
        academic_year,
        annexure_academic_year,
        prior_cycle_id,
        default_capacity,
        min_tail_ratio,
        sectioning_strategy,
        workload_credits_per_faculty,
        config: customConfig,
      } = req.body;

      if (!academic_year) {
        await t.rollback();
        return res.status(400).json({ message: 'academic_year is required', code: 'VALIDATION_ERROR' });
      }

      // Check duplicate
      const existing = await PlanCycle.findOne({
        where: { academic_year },
        transaction: t,
      });
      if (existing) {
        await t.rollback();
        return res.status(409).json({ message: 'Cycle already exists for academic year', code: 'CYCLE_EXISTS' });
      }

      // Merge and validate config
      const mergedConfig = { ...DEFAULT_CONFIG, ...(customConfig || {}) };
      try {
        validateConfig(mergedConfig);
      } catch (configErr) {
        await t.rollback();
        return res.status(400).json({ message: configErr.message, code: configErr.code || 'CONFIG_INVALID' });
      }

      const cycle = await PlanCycle.create(
        {
          academic_year,
          annexure_academic_year: annexure_academic_year || academic_year,
          prior_cycle_id: prior_cycle_id || null,
          default_capacity: default_capacity || 40,
          min_tail_ratio: min_tail_ratio || 0.75,
          sectioning_strategy: sectioning_strategy || 'FILL_THEN_REBALANCE',
          workload_credits_per_faculty: workload_credits_per_faculty || 12,
          config: mergedConfig,
          created_by: req.user?.userId ? parseInt(req.user.userId, 10) : null,
          status: 'DRAFT',
        },
        { transaction: t }
      );

      // Auto-create plan_submission rows for every department with >= 1 area
      const departmentsWithAreas = await Area.findAll({
        attributes: [
          [sequelize.fn('DISTINCT', sequelize.col('department_id')), 'department_id'],
        ],
        where: {
          department_id: { [sequelize.Sequelize.Op.ne]: null },
        },
        raw: true,
        transaction: t,
      });

      const deptIds = departmentsWithAreas
        .map(a => a.department_id)
        .filter(id => id !== null && id !== undefined);

      if (deptIds.length > 0) {
        const submissionRows = deptIds.map(deptId => ({
          cycle_id: cycle.id,
          department_id: deptId,
          status: 'OPEN',
          completeness: {},
        }));

        await PlanSubmission.bulkCreate(submissionRows, { transaction: t, ignoreDuplicates: true });
      }

      await t.commit();

      await logAudit({
        cycleId: cycle.id,
        entity: 'CYCLE',
        entityId: cycle.id,
        action: 'CREATE',
        after: cycle.toJSON(),
        user: req.user,
      });

      return res.status(201).json({ data: cycle });
    } catch (err) {
      await t.rollback();
      console.error('[cycleController.createCycle]', err);
      return res.status(500).json({ message: 'Failed to create planning cycle', code: 'SERVER_ERROR', details: err.message });
    }
  },

  /**
   * GET /api/planning/cycles/:id
   * Gets cycle by ID along with allowed transitions.
   */
  async getCycle(req, res) {
    try {
      const cycle = await PlanCycle.findByPk(req.params.id);
      if (!cycle) {
        return res.status(404).json({ message: 'Cycle not found', code: 'CYCLE_NOT_FOUND' });
      }

      const allowed_transitions = TRANSITIONS[cycle.status] || [];

      return res.json({
        data: {
          ...cycle.toJSON(),
          allowed_transitions,
        },
      });
    } catch (err) {
      console.error('[cycleController.getCycle]', err);
      return res.status(500).json({ message: 'Failed to fetch cycle', code: 'SERVER_ERROR', details: err.message });
    }
  },

  /**
   * PATCH /api/planning/cycles/:id
   * Updates cycle settings. Whitelist only. Rejects with 409 if cycle is LOCKED.
   */
  async updateCycle(req, res) {
    try {
      const cycle = await PlanCycle.findByPk(req.params.id);
      if (!cycle) {
        return res.status(404).json({ message: 'Cycle not found', code: 'CYCLE_NOT_FOUND' });
      }

      if (cycle.status === 'LOCKED') {
        return res.status(409).json({ message: 'Cannot modify a locked cycle', code: 'CYCLE_LOCKED' });
      }

      const before = cycle.toJSON();
      const whitelist = [
        'default_capacity',
        'min_tail_ratio',
        'sectioning_strategy',
        'workload_credits_per_faculty',
        'config',
        'annexure_academic_year',
      ];

      for (const field of whitelist) {
        if (req.body[field] !== undefined) {
          if (field === 'config') {
            const merged = { ...cycle.config, ...req.body.config };
            validateConfig(merged);
            cycle.config = merged;
          } else {
            cycle[field] = req.body[field];
          }
        }
      }

      cycle.updated_at = new Date();
      await cycle.save();

      await logAudit({
        cycleId: cycle.id,
        entity: 'CYCLE',
        entityId: cycle.id,
        action: 'UPDATE',
        before,
        after: cycle.toJSON(),
        user: req.user,
      });

      return res.json({ data: cycle });
    } catch (err) {
      console.error('[cycleController.updateCycle]', err);
      if (err.code === 'CONFIG_INVALID') {
        return res.status(400).json({ message: err.message, code: err.code });
      }
      return res.status(500).json({ message: 'Failed to update cycle', code: 'SERVER_ERROR', details: err.message });
    }
  },

  /**
   * POST /api/planning/cycles/:id/transition
   * Transitions cycle to next legal state.
   */
  async transitionCycle(req, res) {
    try {
      const { to, reason } = req.body;
      const cycle = await PlanCycle.findByPk(req.params.id);
      if (!cycle) {
        return res.status(404).json({ message: 'Cycle not found', code: 'CYCLE_NOT_FOUND' });
      }

      const legalNext = TRANSITIONS[cycle.status] || [];
      if (!legalNext.includes(to)) {
        return res.status(400).json({
          message: `Cannot transition cycle from ${cycle.status} to ${to}`,
          code: 'INVALID_TRANSITION',
          allowed: legalNext,
        });
      }

      const moveKey = `${cycle.status}->${to}`;
      if (BACKWARD_MOVES.has(moveKey) && (!reason || !String(reason).trim())) {
        return res.status(400).json({
          message: 'A reason is required for backward cycle transitions',
          code: 'REASON_REQUIRED',
        });
      }

      let warnings = [];

      // Guard: -> FACULTY_ENTRY requires 0 V011/V012 errors
      if (to === 'FACULTY_ENTRY') {
        const rustUrl = process.env.PLANNING_RUST_URL || 'http://127.0.0.1:8088';
        try {
          const resp = await axios.post(
            `${rustUrl}/v1/validate/cycle`,
            { cycle_id: cycle.id },
            {
              headers: {
                'X-Internal-Key': process.env.PLANNING_RUST_INTERNAL_KEY || '',
              },
              timeout: 3000,
            }
          );
          const findings = resp.data?.findings || [];
          const blockers = findings.filter(f => (f.rule === 'V011' || f.rule === 'V012') && f.severity === 'ERROR');
          if (blockers.length > 0) {
            return res.status(400).json({
              message: 'Cannot transition to FACULTY_ENTRY with unresolved owners or invalid credits (V011/V012)',
              code: 'VALIDATION_FAILED',
              details: blockers,
            });
          }
        } catch (rustErr) {
          warnings.push(`Rust validation service unavailable (${rustErr.message}); skipped V011/V012 pre-check.`);
        }
      }

      // Guard: -> LOCKED requires all plan_submission.status = 'APPROVED'
      if (to === 'LOCKED') {
        const unapprovedCount = await PlanSubmission.count({
          where: {
            cycle_id: cycle.id,
            status: { [sequelize.Sequelize.Op.ne]: 'APPROVED' },
          },
        });
        if (unapprovedCount > 0) {
          return res.status(400).json({
            message: `Cannot lock cycle: ${unapprovedCount} department submissions are not yet APPROVED`,
            code: 'SUBMISSIONS_INCOMPLETE',
          });
        }
        cycle.locked_at = new Date();
        cycle.locked_by = req.user?.userId ? parseInt(req.user.userId, 10) : null;
      }

      const prevStatus = cycle.status;
      cycle.status = to;
      cycle.updated_at = new Date();
      await cycle.save();

      await logAudit({
        cycleId: cycle.id,
        entity: 'CYCLE',
        entityId: cycle.id,
        action: 'TRANSITION',
        before: { status: prevStatus },
        after: { status: to, reason: reason || null },
        user: req.user,
      });

      return res.json({
        data: cycle,
        ...(warnings.length > 0 ? { warnings } : {}),
      });
    } catch (err) {
      console.error('[cycleController.transitionCycle]', err);
      return res.status(500).json({ message: 'Failed to transition cycle', code: 'SERVER_ERROR', details: err.message });
    }
  },
};

module.exports = cycleController;
