// server/controllers/planning/generationSummaryController.js
'use strict';

const { PlanCycle } = require('../../../../models/planning');
const permissionGate = require('../../../../service/planning/permissionGate');
const {
  getCurrentPlanSummary,
  getSchoolSummary,
  getDepartmentSummary,
  getUniqueCourseSummary,
  getSectionSummary,
  getGenerationSourceSummary,
} = require('../../../../service/planning/reports/currentPlanSummary');
const { getFacultySufficiency } = require('../../../../service/planning/reports/sufficiency');

/**
 * Extracts scope department IDs for non-admin requests.
 * Returns null if user is admin (unscoped).
 */
function getScopeDepartmentIds(req) {
  const scope = req?.planningScope;
  const user = req?.user;
  const isAdmin = (scope && scope.is_admin) || (user && user.role === 'admin');
  if (isAdmin) return null;
  return scope?.departments?.map(d => Number(d.id)).filter(id => !isNaN(id)) || [];
}

/**
 * Helper to handle errors uniformly.
 */
function handleError(res, err, prefix) {
  console.error(`[generationSummaryController.${prefix}]`, err);
  const status = err.http || 500;
  const code = err.code || 'SERVER_ERROR';
  return res.status(status).json({
    message: err.message || 'An unexpected error occurred',
    code,
    details: err.details || null,
  });
}

const generationSummaryController = {
  /**
   * GET /api/planning/cycles/:id/summary
   */
  async getCurrentSummary(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ message: 'Cycle not found', code: 'CYCLE_NOT_FOUND' });
      }

      permissionGate.assert(req, { action: 'REPORT_READ', cycle });
      const scopeDeptIds = getScopeDepartmentIds(req);

      const result = await getCurrentPlanSummary(cycleId, { scopeDepartmentIds: scopeDeptIds });

      return res.json({
        data: result,
        meta: {
          cycle_id: cycleId,
          generated_at: cycle.updated_at,
        },
      });
    } catch (err) {
      return handleError(res, err, 'getCurrentSummary');
    }
  },

  /**
   * GET /api/planning/cycles/:id/summary/schools
   */
  async getSchools(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ message: 'Cycle not found', code: 'CYCLE_NOT_FOUND' });
      }

      permissionGate.assert(req, { action: 'REPORT_READ', cycle });
      const scopeDeptIds = getScopeDepartmentIds(req);

      const result = await getSchoolSummary(cycleId, { scopeDepartmentIds: scopeDeptIds });

      return res.json({
        data: result,
        meta: {
          cycle_id: cycleId,
          generated_at: cycle.updated_at,
        },
      });
    } catch (err) {
      return handleError(res, err, 'getSchools');
    }
  },

  /**
   * GET /api/planning/cycles/:id/summary/departments
   */
  async getDepartments(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ message: 'Cycle not found', code: 'CYCLE_NOT_FOUND' });
      }

      permissionGate.assert(req, { action: 'REPORT_READ', cycle });
      const scopeDeptIds = getScopeDepartmentIds(req);

      const result = await getDepartmentSummary(cycleId, { scopeDepartmentIds: scopeDeptIds });

      return res.json({
        data: result,
        meta: {
          cycle_id: cycleId,
          generated_at: cycle.updated_at,
        },
      });
    } catch (err) {
      return handleError(res, err, 'getDepartments');
    }
  },

  /**
   * GET /api/planning/cycles/:id/summary/unique-courses
   */
  async getUniqueCourses(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ message: 'Cycle not found', code: 'CYCLE_NOT_FOUND' });
      }

      permissionGate.assert(req, { action: 'REPORT_READ', cycle });
      const scopeDeptIds = getScopeDepartmentIds(req);

      const result = await getUniqueCourseSummary(cycleId, { scopeDepartmentIds: scopeDeptIds });

      return res.json({
        data: result,
        meta: {
          cycle_id: cycleId,
          generated_at: cycle.updated_at,
          total: result.length,
        },
      });
    } catch (err) {
      return handleError(res, err, 'getUniqueCourses');
    }
  },

  /**
   * GET /api/planning/cycles/:id/summary/sufficiency
   */
  async getSufficiency(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ message: 'Cycle not found', code: 'CYCLE_NOT_FOUND' });
      }

      permissionGate.assert(req, { action: 'REPORT_READ', cycle });
      const scopeDeptIds = getScopeDepartmentIds(req);

      const includeEmpty = req.query.include_empty === 'true' || req.query.include_empty === 1;
      const result = await getFacultySufficiency(cycleId, { include_empty: includeEmpty }, scopeDeptIds);

      return res.json({
        data: {
          rows: result.rows,
          total: result.total,
        },
        meta: {
          cycle_id: cycleId,
          generated_at: cycle.updated_at,
          ...result.meta,
        },
      });
    } catch (err) {
      return handleError(res, err, 'getSufficiency');
    }
  },

  /**
   * GET /api/planning/cycles/:id/summary/sources
   */
  async getSources(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ message: 'Cycle not found', code: 'CYCLE_NOT_FOUND' });
      }

      permissionGate.assert(req, { action: 'REPORT_READ', cycle });

      const result = await getGenerationSourceSummary(cycleId);

      return res.json({
        data: result,
        meta: {
          cycle_id: cycleId,
          generated_at: cycle.updated_at,
        },
      });
    } catch (err) {
      return handleError(res, err, 'getSources');
    }
  },
};

module.exports = generationSummaryController;
