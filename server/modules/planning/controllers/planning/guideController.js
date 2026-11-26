// server/controllers/planning/guideController.js
'use strict';

const sequelize = require('../../../../config/connection');
const { QueryTypes, Op } = require('sequelize');
const { PlanCycle, PlanOffering, PlanSubmission } = require('../../../../models/planning');
const Area = require('../../../../models/Area');
const {
  DEFAULT_CONFIG,
  validateConfig,
  isValidAcademicYear,
  normalizeStoredAcademicYear,
} = require('../../../../service/planning/planningConfig');
const { logAudit } = require('../../../../service/planning/auditLogger');
const { getStartContext } = require('../../../../service/planning/guide/startContext');
const { getReadiness } = require('../../../../service/planning/guide/readiness');

const guideController = {
  /**
   * GET /api/planning/start-context
   * Returns planning start context for the wizard and Planning Home.
   */
  async getStartContext(req, res) {
    try {
      const data = await getStartContext({
        user: req.user,
        scope: req.planningScope || {},
        workflowVersion: parseInt(req.query.workflow_version, 10) || undefined,
      });
      return res.json({ data });
    } catch (err) {
      console.error('[guideController.getStartContext]', err);
      return res.status(500).json({
        message: 'Failed to fetch start context',
        code: 'SERVER_ERROR',
        details: err.message,
      });
    }
  },

  /**
   * POST /api/planning/cycles/start
   * Admin-only: creates cycle from suggested context and optionally launches pipeline.
   */
  async startCycle(req, res) {
    const t = await sequelize.transaction();
    try {
      const effectiveWorkflowVersion = req.body.workflow_version !== undefined
        ? Number(req.body.workflow_version)
        : 2;
      if (![1, 2].includes(effectiveWorkflowVersion)) {
        await t.rollback();
        return res.status(400).json({
          message: 'workflow_version must be 1 or 2.',
          code: 'VALIDATION_ERROR',
        });
      }
      // 1. Fetch suggestions to use as defaults
      const startCtx = await getStartContext({
        user: req.user,
        scope: req.planningScope || {},
        workflowVersion: effectiveWorkflowVersion,
      });
      const suggested = startCtx.suggested || {};

      const academic_year = req.body.academic_year !== undefined
        ? req.body.academic_year
        : normalizeStoredAcademicYear(suggested.academic_year);
      const annexure_academic_year = academic_year;
      if (!isValidAcademicYear(academic_year)) {
        await t.rollback();
        return res.status(400).json({
          message: 'academic_year must use the exact YYYY-YY format, for example 2025-26.',
          code: 'VALIDATION_ERROR',
        });
      }
      if (req.body.annexure_academic_year !== undefined
        && req.body.annexure_academic_year !== academic_year) {
        await t.rollback();
        return res.status(400).json({
          message: 'annexure_academic_year must match academic_year. Planning uses records from the selected academic year only.',
          code: 'ACADEMIC_YEAR_MISMATCH',
        });
      }
      let prior_cycle_id =
        req.body.prior_cycle_id !== undefined ? req.body.prior_cycle_id : suggested.prior_cycle_id;
      if (!prior_cycle_id) {
        const candidate = await PlanCycle.findOne({
          include: [{
            model: PlanOffering,
            as: 'offerings',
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
          prior_cycle_id = candidate.id;
        }
      }
      const default_capacity =
        req.body.default_capacity !== undefined ? req.body.default_capacity : (suggested.default_capacity || 40);
      const copy_forward = req.body.copy_forward || {
        source: prior_cycle_id ? 'PRIOR_CYCLE' : 'NONE',
        faculty: 'REGULAR_ONLY',
      };
      const run_pipeline = Boolean(req.body.run_pipeline);

      if (!academic_year) {
        await t.rollback();
        return res.status(400).json({
          message: 'academic_year is required',
          code: 'VALIDATION_ERROR',
        });
      }

      // Check if annexure ledger rows exist for this year (only required for legacy v1 cycles)
      if (effectiveWorkflowVersion === 1) {
        const [ledgerCount] = await sequelize.query(
          `SELECT COUNT(*) AS total FROM app.annexurestudentcourses WHERE academic_year = :ay`,
          { replacements: { ay: annexure_academic_year }, type: QueryTypes.SELECT, transaction: t }
        );
        if (parseInt(ledgerCount?.total || '0', 10) === 0) {
          await t.rollback();
          return res.status(400).json({
            message: `No course allocation data found for "${annexure_academic_year}". Run Course Allocation first.`,
            code: 'NO_LEDGER',
          });
        }
      }

      // Check duplicate
      const existing = await PlanCycle.findOne({
        where: { academic_year },
        transaction: t,
      });
      if (existing) {
        await t.rollback();
        return res.status(409).json({
          message: 'Cycle already exists for academic year',
          code: 'CYCLE_EXISTS',
        });
      }

      // Merge config and store start intent
      const mergedConfig = {
        ...DEFAULT_CONFIG,
        allocation: {
          ...DEFAULT_CONFIG.allocation,
          academicYear: academic_year,
        },
        start: {
          copy_forward,
          started_by: req.user?.userId || null,
          started_at: new Date().toISOString(),
        },
      };

      try {
        validateConfig(mergedConfig);
      } catch (configErr) {
        await t.rollback();
        return res.status(400).json({
          message: configErr.message,
          code: configErr.code || 'CONFIG_INVALID',
        });
      }

      const cycle = await PlanCycle.create(
        {
          academic_year,
          annexure_academic_year,
          workflow_version: effectiveWorkflowVersion,
          prior_cycle_id: prior_cycle_id || null,
          default_capacity,
          min_tail_ratio: 0.75,
          sectioning_strategy: 'FILL_THEN_REBALANCE',
          workload_credits_per_faculty: 12,
          config: mergedConfig,
          created_by: req.user?.userId ? parseInt(req.user.userId, 10) : null,
          status: 'DRAFT',
        },
        { transaction: t }
      );

      // Auto-create plan_submission rows for each department with >= 1 area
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
        .map((a) => a.department_id)
        .filter((id) => id !== null && id !== undefined);

      if (deptIds.length > 0) {
        const submissionRows = deptIds.map((deptId) => ({
          cycle_id: cycle.id,
          department_id: deptId,
          status: 'OPEN',
          completeness: {},
        }));
        await PlanSubmission.bulkCreate(submissionRows, {
          transaction: t,
          ignoreDuplicates: true,
        });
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
        data: {
          cycle,
        },
      });
    } catch (err) {
      await t.rollback();
      console.error('[guideController.startCycle]', err);
      return res.status(500).json({
        message: 'Failed to start planning cycle',
        code: 'SERVER_ERROR',
        details: err.message,
      });
    }
  },

  /**
   * POST /api/planning/cycles/:id/pipeline/run
   * RETIRED in Phase 1: Replaced by direct generation POST /api/planning/cycles/:id/generate
   */
  async runPipeline(req, res) {
    return res.status(410).json({
      error: {
        code: 'ROUTE_RETIRED',
        message: 'Pipeline runner job has been retired. Use POST /api/planning/cycles/:id/generate.',
      },
    });
  },

  /**
   * GET /api/planning/cycles/:id/readiness
   * Returns readiness checklist and role-scoped guidance.
   */
  async getReadiness(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const readiness = await getReadiness(cycleId, {
        user: req.user,
        scope: req.planningScope || {},
      });
      return res.json({ data: readiness });
    } catch (err) {
      console.error('[guideController.getReadiness]', err);
      return res.status(err.status || 500).json({
        message: err.message || 'Failed to fetch cycle readiness',
        code: err.code || 'SERVER_ERROR',
        details: err.message,
      });
    }
  },
};

module.exports = guideController;
