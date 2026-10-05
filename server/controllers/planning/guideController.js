// server/controllers/planning/guideController.js
'use strict';

const sequelize = require('../../config/connection');
const { QueryTypes } = require('sequelize');
const { PlanCycle, PlanSubmission } = require('../../models/planning');
const Area = require('../../models/Area');
const { DEFAULT_CONFIG, validateConfig } = require('../../service/planning/planningConfig');
const { logAudit } = require('../../service/planning/auditLogger');
const { addPlanningJob } = require('../../queues/planningQueue');
const { getStartContext } = require('../../service/planning/guide/startContext');
const { getReadiness } = require('../../service/planning/guide/readiness');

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
      // 1. Fetch suggestions to use as defaults
      const startCtx = await getStartContext({ user: req.user, scope: req.planningScope || {} });
      const suggested = startCtx.suggested || {};

      const academic_year = req.body.academic_year || suggested.academic_year;
      const annexure_academic_year =
        req.body.annexure_academic_year || suggested.annexure_academic_year || academic_year;
      const prior_cycle_id =
        req.body.prior_cycle_id !== undefined ? req.body.prior_cycle_id : suggested.prior_cycle_id;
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

      // Check if annexure ledger rows exist for this year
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

      // If run_pipeline is requested, enqueue PIPELINE_RUN
      let jobId = null;
      if (run_pipeline) {
        const job = await addPlanningJob('PIPELINE_RUN', {
          cycleId: cycle.id,
          body: {
            copy_forward,
          },
          user: {
            userId: req.user?.userId,
            username: req.user?.username,
          },
        });
        jobId = job.id;
      }

      return res.status(201).json({
        data: {
          cycle,
          ...(jobId ? { jobId } : {}),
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
   * Admin-only: Enqueues PIPELINE_RUN job.
   */
  async runPipeline(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({
          message: `Cycle ${cycleId} not found`,
          code: 'CYCLE_NOT_FOUND',
        });
      }

      const allowed = ['DRAFT', 'DEMAND_READY', 'SECTIONED'];
      if (!allowed.includes(cycle.status)) {
        return res.status(409).json({
          message: `Cannot run pipeline on cycle in state "${cycle.status}". Allowed states: ${allowed.join(', ')}`,
          code: 'CYCLE_STATE',
        });
      }

      const job = await addPlanningJob('PIPELINE_RUN', {
        cycleId,
        body: req.body || {},
        user: {
          userId: req.user?.userId,
          username: req.user?.username,
        },
      });

      return res.status(202).json({
        data: {
          jobId: job.id,
          type: 'PIPELINE_RUN',
          cycleId,
        },
      });
    } catch (err) {
      console.error('[guideController.runPipeline]', err);
      return res.status(err.status || 500).json({
        message: err.message || 'Failed to enqueue pipeline job',
        code: err.code || 'SERVER_ERROR',
        details: err.message,
      });
    }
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
