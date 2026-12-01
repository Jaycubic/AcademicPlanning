// server/controllers/planning/cycleController.js
'use strict';

const axios = require('axios');
const sequelize = require('../../../../config/connection');
const {
  PlanCycle,
  PlanOffering,
  PlanSection,
  PlanSubmission,
} = require('../../../../models/planning');
const Department = require('../../../../models/Department');
const Area = require('../../../../models/Area');
const { Op } = require('sequelize');
const {
  DEFAULT_CONFIG,
  validateConfig,
  isValidAcademicYear,
  getCycleAcademicYear,
} = require('../../../../service/planning/planningConfig');
const { logAudit } = require('../../../../service/planning/auditLogger');
const { cycleDeleteBlockers } = require('../../../../service/planning/cycleDeletion');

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

const { loadCycleCounts } = require('../../../../service/planning/cycleCounts');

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

      // Summary counts for all cycles in 3 grouped queries (was 3 queries per cycle)
      const counts = await loadCycleCounts(cycles.map((c) => c.id), { PlanOffering, PlanSection, PlanSubmission });
      const enriched = cycles.map((cycle) => ({ ...cycle.toJSON(), counts: counts.get(cycle.id) }));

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
        workflow_version,
      } = req.body;

      if (!isValidAcademicYear(academic_year)) {
        await t.rollback();
        return res.status(400).json({
          message: 'academic_year must use YYYY-YY format, for example 2025-26.',
          code: 'VALIDATION_ERROR',
        });
      }
      if (annexure_academic_year && !isValidAcademicYear(annexure_academic_year)) {
        await t.rollback();
        return res.status(400).json({
          message: 'annexure_academic_year must use YYYY-YY format, for example 2025-26.',
          code: 'VALIDATION_ERROR',
        });
      }
      if (annexure_academic_year && annexure_academic_year !== academic_year) {
        await t.rollback();
        return res.status(400).json({
          message: 'annexure_academic_year must match academic_year. Planning uses records from the selected academic year only.',
          code: 'ACADEMIC_YEAR_MISMATCH',
        });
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
      if (mergedConfig.allocation?.academicYear
        && mergedConfig.allocation.academicYear !== academic_year) {
        await t.rollback();
        return res.status(400).json({
          message: 'allocation.academicYear must exactly match academic_year.',
          code: 'ACADEMIC_YEAR_MISMATCH',
        });
      }
      mergedConfig.allocation = {
        ...mergedConfig.allocation,
        academicYear: academic_year,
      };
      try {
        validateConfig(mergedConfig);
      } catch (configErr) {
        await t.rollback();
        return res.status(400).json({ message: configErr.message, code: configErr.code || 'CONFIG_INVALID' });
      }

      // Phase 1A: Auto-suggest prior_cycle_id if absent (latest cycle by AY / id with ACTIVE offerings)
      let effectivePriorCycleId = prior_cycle_id || null;
      let autoSuggestedPriorCycleId = null;
      if (!effectivePriorCycleId) {
        const candidate = await PlanCycle.findOne({
          include: [{
            model: PlanOffering,
            where: { status: 'ACTIVE' },
            attributes: [],
            required: true,
          }],
          where: {
            academic_year: { [Op.ne]: academic_year },
          },
          order: [['id', 'DESC']],
          transaction: t,
        });
        if (candidate) {
          effectivePriorCycleId = candidate.id;
          autoSuggestedPriorCycleId = candidate.id;
        }
      }

      const effectiveWorkflowVersion = workflow_version !== undefined ? parseInt(workflow_version, 10) : 2;

      const cycle = await PlanCycle.create(
        {
          academic_year,
          annexure_academic_year: academic_year,
          workflow_version: effectiveWorkflowVersion,
          prior_cycle_id: effectivePriorCycleId,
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

      // Workflow v2: Auto-create initial plan_stage_state rows
      if (effectiveWorkflowVersion === 2) {
        const { STAGE_KEYS } = require('../../../../service/planning/workflow/stageDefinitions');
        const { PlanStageState } = require('../../../../models/planning');
        const stageRows = STAGE_KEYS.map(stage_key => ({
          cycle_id: cycle.id,
          stage_key,
          status: 'NOT_STARTED',
          data_version: 0,
          upstream_versions: {},
        }));
        await PlanStageState.bulkCreate(stageRows, { transaction: t, ignoreDuplicates: true });
      }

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

      return res.status(201).json({
        data: cycle,
        auto_suggested_prior_cycle_id: autoSuggestedPriorCycleId,
      });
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
      const cycleJson = cycle.toJSON();
      const allocConfig = cycleJson.config?.allocation || {};
      if (!Array.isArray(allocConfig.batches) || allocConfig.batches.length === 0) {
        try {
          const setupService = require('../../../../service/planning/workflow/setupService');
          const setupData = await setupService.getSetup(cycle.id);
          const resolvedBatches = setupData?.scope?.selected_batches || setupData?.scope?.in_scope?.map(b => b.batch) || [];
          if (resolvedBatches.length > 0) {
            cycleJson.config = {
              ...(cycleJson.config || {}),
              allocation: {
                ...allocConfig,
                batches: resolvedBatches,
              },
            };
          }
        } catch (_) {}
      }

      return res.json({
        data: {
          ...cycleJson,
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
          if (field === 'annexure_academic_year') {
            const cycleAcademicYear = getCycleAcademicYear(cycle);
            if (!isValidAcademicYear(req.body[field]) || req.body[field] !== cycleAcademicYear) {
              return res.status(400).json({
                message: 'annexure_academic_year must match the cycle academic_year in exact YYYY-YY format.',
                code: 'ACADEMIC_YEAR_MISMATCH',
              });
            }
            cycle[field] = cycleAcademicYear;
          } else if (field === 'config') {
            const merged = { ...cycle.config, ...req.body.config };
            const cycleAcademicYear = getCycleAcademicYear(cycle);
            if (merged.allocation?.academicYear
              && merged.allocation.academicYear !== cycleAcademicYear) {
              return res.status(400).json({
                message: 'allocation.academicYear must exactly match the cycle academic_year.',
                code: 'ACADEMIC_YEAR_MISMATCH',
              });
            }
            merged.allocation = {
              ...merged.allocation,
              academicYear: cycleAcademicYear,
            };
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
        try {
          const proxy = require('../../../../service/planning/rustPlanningProxy');
          const resp = await proxy.validate({ cycle_id: cycle.id });
          const findings = resp?.findings || [];
          const blockers = findings.filter(f => (f.rule === 'V011' || f.rule === 'V012') && f.severity === 'ERROR');
          if (blockers.length > 0) {
            return res.status(409).json({
              message: 'Cannot transition to FACULTY_ENTRY with unresolved owners or invalid credits (V011/V012)',
              code: 'GUARD_FAILED',
              details: blockers,
            });
          }
        } catch (rustErr) {
          warnings.push('Validation skipped: engine offline');
        }
      }

      // Helper to find departments with >= 1 active section in this cycle
      async function getApplicableDepartmentIds() {
        const applicableDepts = await PlanOffering.findAll({
          attributes: [[sequelize.fn('DISTINCT', sequelize.col('plan_offering.department_id')), 'department_id']],
          include: [{
            model: PlanSection,
            as: 'sections',
            attributes: [],
            where: { status: 'ACTIVE' },
            required: true,
          }],
          where: {
            cycle_id: cycle.id,
            status: 'ACTIVE',
            department_id: { [sequelize.Sequelize.Op.ne]: null },
          },
          raw: true,
        });
        return applicableDepts.map(d => Number(d.department_id));
      }

      // Guard: FACULTY_ENTRY -> UNDER_REVIEW: allowed when all_submitted or admin passes {force:true, reason}
      if (cycle.status === 'FACULTY_ENTRY' && to === 'UNDER_REVIEW') {
        const applicableDeptIds = await getApplicableDepartmentIds();
        if (applicableDeptIds.length > 0) {
          const unsubmitted = await PlanSubmission.findAll({
            where: {
              cycle_id: cycle.id,
              department_id: { [sequelize.Sequelize.Op.in]: applicableDeptIds },
              status: { [sequelize.Sequelize.Op.notIn]: ['SUBMITTED', 'APPROVED'] },
            },
            raw: true,
          });

          const isAdmin = req.user?.role === 'admin';
          const isForced = isAdmin && req.body.force === true && req.body.reason && String(req.body.reason).trim().length > 0;

          if (unsubmitted.length > 0 && !isForced) {
            return res.status(400).json({
              message: `Cannot transition to UNDER_REVIEW: ${unsubmitted.length} active department submissions are not yet SUBMITTED or APPROVED`,
              code: 'SUBMISSIONS_INCOMPLETE',
              details: unsubmitted,
            });
          }
        }
      }

      // Guard: -> LOCKED requires all applicable department submissions to be APPROVED
      if (to === 'LOCKED') {
        const applicableDeptIds = await getApplicableDepartmentIds();
        if (applicableDeptIds.length > 0) {
          const unapproved = await PlanSubmission.findAll({
            where: {
              cycle_id: cycle.id,
              department_id: { [sequelize.Sequelize.Op.in]: applicableDeptIds },
              status: { [sequelize.Sequelize.Op.ne]: 'APPROVED' },
            },
            raw: true,
          });
          if (unapproved.length > 0) {
            return res.status(400).json({
              message: `Cannot lock cycle: ${unapproved.length} active department submissions are not yet APPROVED`,
              code: 'SUBMISSIONS_INCOMPLETE',
              details: unapproved,
            });
          }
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

  async deleteCycle(req, res) {
    try {
      const cycle = await PlanCycle.findByPk(req.params.id);
      if (!cycle) {
        return res.status(404).json({ message: 'Cycle not found', code: 'NOT_FOUND' });
      }
      const [dependents, [{ links }]] = await Promise.all([
        PlanCycle.findAll({ where: { prior_cycle_id: cycle.id }, attributes: ['id'], raw: true }),
        sequelize.query(
          `SELECT (SELECT count(*) FROM app.elective_portal_cycle WHERE planning_cycle_id = :id)
                + (SELECT count(*) FROM app.elective_portal_course_resolution WHERE planning_cycle_id = :id) AS links`,
          { replacements: { id: cycle.id }, type: sequelize.QueryTypes.SELECT }
        ),
      ]);
      const blockers = cycleDeleteBlockers(cycle, {
        dependentCycleIds: dependents.map((d) => d.id),
        portalLinks: Number(links) || 0,
      });
      if (blockers.length > 0) {
        return res.status(blockers[0].code === 'INVALID_STATUS' ? 400 : 409).json({
          message: blockers.map((b) => b.message).join(' '),
          code: blockers[0].code,
          blockers,
        });
      }
      await cycle.destroy();
      await logAudit({
        cycleId: cycle.id,
        entity: 'CYCLE',
        entityId: cycle.id,
        action: 'DELETE',
        before: { id: cycle.id, academic_year: cycle.academic_year, status: cycle.status },
        user: req.user,
      });
      return res.json({ data: { id: cycle.id, deleted: true } });
    } catch (err) {
      console.error('[cycleController.deleteCycle]', err);
      return res.status(500).json({ message: 'Failed to delete cycle', code: 'SERVER_ERROR', details: err.message });
    }
  },
};

module.exports = cycleController;
