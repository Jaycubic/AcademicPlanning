// server/controllers/planning/reportController.js
'use strict';

const fs = require('fs');
const { PlanCycle, PlanAuditLog } = require('../../../../models/planning');
const permissionGate = require('../../../../service/planning/permissionGate');
const { addPlanningJob } = require('../../../../queues/planningQueue');
const summaryQueries = require('../../../../service/planning/reports/summaryQueries');
const uniqueCourses = require('../../../../service/planning/reports/uniqueCourses');
const sufficiency = require('../../../../service/planning/reports/sufficiency');
const facultyListReport = require('../../../../service/planning/reports/facultyListReport');
const facultyLoadReport = require('../../../../service/planning/reports/facultyLoadReport');
const parity = require('../../../../service/planning/reports/parity');
const timetableFeed = require('../../../../service/planning/reports/timetableFeed');
const exportStore = require('../../../../service/planning/reports/exportStore');
const { diff } = require('../../../../service/planning/auditLogger');
const {
  getCurrentPlanSummary,
  getSchoolSummary,
  getDepartmentSummary,
  getUniqueCourseSummary,
} = require('../../../../service/planning/reports/currentPlanSummary');
const goldenParity = require('../../../../service/planning/reports/goldenParity');
const timetableReadiness = require('../../../../service/planning/reports/timetableReadiness');
const { buildPlanningWorkbook } = require('../../../../service/planning/reports/xlsxExporter');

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
  console.error(`[reportController.${prefix}]`, err);
  const status = err.http || 500;
  const code = err.code || 'SERVER_ERROR';
  return res.status(status).json({
    message: err.message || 'An unexpected error occurred',
    code,
    details: err.details || null,
  });
}

const reportController = {
  /**
   * GET /api/planning/cycles/:id/summary/school
   */
  async getSchoolSummary(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ message: 'Cycle not found', code: 'CYCLE_NOT_FOUND' });
      }

      permissionGate.assert(req, { action: 'REPORT_READ', cycle });
      const scopeDeptIds = getScopeDepartmentIds(req);

      // Use Phase 4 canonical summary query
      const result = await getSchoolSummary(cycleId, { scopeDepartmentIds: scopeDeptIds });
      return res.json({ data: result });
    } catch (err) {
      return handleError(res, err, 'getSchoolSummary');
    }
  },

  /**
   * GET /api/planning/cycles/:id/summary/department
   */
  async getDepartmentSummary(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ message: 'Cycle not found', code: 'CYCLE_NOT_FOUND' });
      }

      permissionGate.assert(req, { action: 'REPORT_READ', cycle });
      const scopeDeptIds = getScopeDepartmentIds(req);

      // Use Phase 4 canonical summary query
      const result = await getDepartmentSummary(cycleId, { scopeDepartmentIds: scopeDeptIds });
      return res.json({ data: result });
    } catch (err) {
      return handleError(res, err, 'getDepartmentSummary');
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

      const isDetail = req.query.detail === 'true' || req.query.detail === 1;
      if (isDetail) {
        // Use Phase 4 canonical summary query for detail view
        const result = await getUniqueCourseSummary(cycleId, { scopeDepartmentIds: scopeDeptIds });
        return res.json({
          data: result,
          meta: {
            cycle_id: cycleId,
            generated_at: cycle.updated_at,
            total: result.length,
          },
        });
      }

      // Summary view - use existing uniqueCourses for backwards compatibility
      const result = await uniqueCourses.getUniqueCoursesSummary(cycleId, scopeDeptIds);
      return res.json({
        data: {
          rows: result.rows,
          total: result.total,
        },
        meta: result.meta,
      });
    } catch (err) {
      return handleError(res, err, 'getUniqueCourses');
    }
  },

  /**
   * GET /api/planning/cycles/:id/summary/faculty-sufficiency
   */
  async getFacultySufficiency(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ message: 'Cycle not found', code: 'CYCLE_NOT_FOUND' });
      }

      permissionGate.assert(req, { action: 'REPORT_READ', cycle });
      const scopeDeptIds = getScopeDepartmentIds(req);

      const includeEmpty = req.query.include_empty === 'true' || req.query.include_empty === 1;
      const result = await sufficiency.getFacultySufficiency(cycleId, { include_empty: includeEmpty }, scopeDeptIds);

      return res.json({
        data: {
          rows: result.rows,
          total: result.total,
        },
        meta: result.meta,
      });
    } catch (err) {
      return handleError(res, err, 'getFacultySufficiency');
    }
  },

  /**
   * GET /api/planning/cycles/:id/summary/faculty-list
   */
  async getFacultyList(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ message: 'Cycle not found', code: 'CYCLE_NOT_FOUND' });
      }

      permissionGate.assert(req, { action: 'REPORT_READ', cycle });
      const scopeDeptIds = getScopeDepartmentIds(req);

      const result = await facultyListReport.getFacultyList(cycleId, req.query, scopeDeptIds);
      return res.json({
        data: result.rows,
        meta: {
          total: result.total,
          page: result.page,
          limit: result.limit,
          total_pages: result.total_pages,
          ...result.meta,
        },
      });
    } catch (err) {
      return handleError(res, err, 'getFacultyList');
    }
  },

  /**
   * GET /api/planning/cycles/:id/summary/faculty-load
   */
  async getFacultyLoad(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ message: 'Cycle not found', code: 'CYCLE_NOT_FOUND' });
      }

      permissionGate.assert(req, { action: 'REPORT_READ', cycle });
      const scopeDeptIds = getScopeDepartmentIds(req);

      const result = await facultyLoadReport.getFacultyLoadReport(cycleId, req.query, scopeDeptIds);
      return res.json({
        data: result.rows,
        meta: {
          total: result.total,
          page: result.page,
          limit: result.limit,
          total_pages: result.total_pages,
          ...result.meta,
        },
      });
    } catch (err) {
      return handleError(res, err, 'getFacultyLoad');
    }
  },

  /**
   * GET /api/planning/cycles/:id/export
   * Direct Excel streaming download handled synchronously by Node.js.
   */
  async directExport(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ message: 'Cycle not found', code: 'CYCLE_NOT_FOUND' });
      }

      permissionGate.assert(req, { action: 'REPORT_READ', cycle });

      const scope = req?.planningScope;
      const user = req?.user;
      const isAdmin = (scope && scope.is_admin) || (user && user.role === 'admin');

      let exportScope = req.query?.scope || req.body?.scope || 'FULL';
      let rawDeptIds = req.query?.department_ids || req.body?.department_ids || null;
      let departmentIds = null;

      if (typeof rawDeptIds === 'string') {
        departmentIds = rawDeptIds.split(',').map(Number).filter(id => !isNaN(id));
      } else if (Array.isArray(rawDeptIds)) {
        departmentIds = rawDeptIds.map(Number).filter(id => !isNaN(id));
      }

      // Non-admins are forced to DEPARTMENT scope with their own departments
      if (!isAdmin) {
        exportScope = 'DEPARTMENT';
        departmentIds = scope?.departments?.map(d => Number(d.id)).filter(id => !isNaN(id)) || [];
      } else if (exportScope === 'DEPARTMENT' && Array.isArray(departmentIds)) {
        departmentIds = departmentIds.map(Number).filter(id => !isNaN(id));
      }

      const workbook = await buildPlanningWorkbook(cycleId, {
        scope: exportScope,
        department_ids: departmentIds,
      });

      const safeYear = (cycle.academic_year || `cycle_${cycleId}`).replace(/[^a-zA-Z0-9_-]/g, '_');
      const filename = `Academic_Planning_${safeYear}.xlsx`;

      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

      await workbook.xlsx.write(res);
      res.end();
    } catch (err) {
      console.error('[reportController.directExport]', err);
      return handleError(res, err, 'directExport');
    }
  },

  /**
   * POST /api/planning/cycles/:id/export
   */
  async startExport(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ message: 'Cycle not found', code: 'CYCLE_NOT_FOUND' });
      }

      permissionGate.assert(req, { action: 'REPORT_READ', cycle });

      const scope = req?.planningScope;
      const user = req?.user;
      const isAdmin = (scope && scope.is_admin) || (user && user.role === 'admin');

      let exportScope = req.body?.scope || 'FULL';
      let departmentIds = req.body?.department_ids || null;

      // Non-admins are forced to DEPARTMENT scope with their own departments
      if (!isAdmin) {
        exportScope = 'DEPARTMENT';
        departmentIds = scope?.departments?.map(d => Number(d.id)).filter(id => !isNaN(id)) || [];
      } else if (exportScope === 'DEPARTMENT' && Array.isArray(departmentIds)) {
        departmentIds = departmentIds.map(Number).filter(id => !isNaN(id));
      }

      // Check if client requested direct export
      if (req.query?.direct === 'true' || req.body?.direct === true) {
        return reportController.directExport(req, res);
      }

      try {
        const job = await addPlanningJob('EXPORT_XLSX', {
          cycleId,
          scope: exportScope,
          department_ids: departmentIds,
          user: {
            userId: user?.userId || null,
            username: user?.username || null,
          },
        });

        return res.status(202).json({
          data: {
            jobId: job.id,
            type: 'EXPORT_XLSX',
            cycleId,
          },
        });
      } catch (jobErr) {
        console.warn('[reportController.startExport] BullMQ queue unavailable, falling back to direct export:', jobErr.message);
        return reportController.directExport(req, res);
      }
    } catch (err) {
      return handleError(res, err, 'startExport');
    }
  },

  /**
   * GET /api/planning/exports/:fileId
   */
  async downloadExport(req, res) {
    try {
      const fileId = req.params.fileId;
      const meta = await exportStore.getExportMetadata(fileId);

      if (!meta) {
        return res.status(404).json({
          message: 'Export file has expired or was not found. Please initiate a new export.',
          code: 'EXPORT_EXPIRED',
        });
      }

      // Permissions: creator or admin
      const scope = req?.planningScope;
      const user = req?.user;
      const isAdmin = (scope && scope.is_admin) || (user && user.role === 'admin');

      if (!isAdmin && meta.user_id && Number(meta.user_id) !== Number(user?.userId)) {
        return res.status(403).json({
          message: 'Access denied to this export file',
          code: 'FORBIDDEN',
        });
      }

      const filePath = exportStore.getExportFilePath(fileId);
      if (!filePath || !fs.existsSync(filePath)) {
        return res.status(404).json({
          message: 'Export file has expired or was not found. Please initiate a new export.',
          code: 'EXPORT_EXPIRED',
        });
      }

      const filename = meta.filename || 'Academic_Planning.xlsx';
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

      const fileStream = fs.createReadStream(filePath);
      fileStream.pipe(res);
    } catch (err) {
      return handleError(res, err, 'downloadExport');
    }
  },

  /**
   * GET /api/planning/cycles/:id/parity
   */
  async getParity(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ message: 'Cycle not found', code: 'CYCLE_NOT_FOUND' });
      }

      permissionGate.assert(req, { action: 'REPORT_READ', cycle });

      const againstCycleId = req.query.against ? parseInt(req.query.against, 10) : null;

      if (againstCycleId) {
        // Diff mode requires admin
        const scope = req?.planningScope;
        const user = req?.user;
        const isAdmin = (scope && scope.is_admin) || (user && user.role === 'admin');
        if (!isAdmin) {
          return res.status(403).json({
            message: 'Access denied. Parity diff comparison requires admin privileges.',
            code: 'FORBIDDEN',
          });
        }

        const diffResult = await parity.getParityDiff(cycleId, againstCycleId, req.query);
        return res.json({ data: diffResult });
      }

      // Baseline mode
      if (cycle.is_baseline) {
        const goldenResult = await parity.getParityGolden(cycleId);
        return res.json({ data: goldenResult });
      }

      // Default: run structural golden parity against reference fixture
      const goldenResult = await goldenParity.compareCycleToGolden(cycleId);
      return res.json({ data: goldenResult });
    } catch (err) {
      return handleError(res, err, 'getParity');
    }
  },

  /**
   * GET /api/planning/cycles/:id/golden-parity
   */
  async getGoldenParity(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ message: 'Cycle not found', code: 'CYCLE_NOT_FOUND' });
      }

      permissionGate.assert(req, { action: 'REPORT_READ', cycle });
      const result = await goldenParity.compareCycleToGolden(cycleId);
      return res.json({ data: result });
    } catch (err) {
      return handleError(res, err, 'getGoldenParity');
    }
  },

  /**
   * GET /api/planning/cycles/:id/timetable-readiness
   */
  async getTimetableReadiness(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ message: 'Cycle not found', code: 'CYCLE_NOT_FOUND' });
      }

      permissionGate.assert(req, { action: 'REPORT_READ', cycle });
      const result = await timetableReadiness.getTimetableReadiness(cycleId);
      return res.json({ data: result });
    } catch (err) {
      return handleError(res, err, 'getTimetableReadiness');
    }
  },

  /**
   * GET /api/planning/cycles/:id/timetable-feed
   */
  async getTimetableFeed(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ message: 'Cycle not found', code: 'CYCLE_NOT_FOUND' });
      }

      permissionGate.assert(req, { action: 'REPORT_READ', cycle });
      const scopeDeptIds = getScopeDepartmentIds(req);

      const result = await timetableFeed.getTimetableFeed(cycleId, req.query, scopeDeptIds);

      if (req.query.format === 'csv') {
        const csvContent = timetableFeed.timetableFeedToCsv(result.rows);
        const filename = `timetable_feed_${cycle.academic_year.replace(/\s+/g, '_')}.csv`;
        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        return res.send(csvContent);
      }

      return res.json({
        data: result.rows,
        meta: result.meta,
      });
    } catch (err) {
      return handleError(res, err, 'getTimetableFeed');
    }
  },

  /**
   * GET /api/planning/cycles/:id/audit
   */
  async getAudit(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ message: 'Cycle not found', code: 'CYCLE_NOT_FOUND' });
      }

      // Admin only
      const scope = req?.planningScope;
      const user = req?.user;
      const isAdmin = (scope && scope.is_admin) || (user && user.role === 'admin');
      if (!isAdmin) {
        return res.status(403).json({
          message: 'Access denied. Audit logs require admin privileges.',
          code: 'FORBIDDEN',
        });
      }

      const {
        entity = null,
        q = null,
        page = 1,
        limit = 50,
      } = req.query;

      const pageNum = Math.max(1, parseInt(page, 10) || 1);
      const limitNum = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
      const offset = (pageNum - 1) * limitNum;

      const whereClause = { cycle_id: cycleId };
      if (entity) {
        whereClause.entity = entity;
      }

      const { count, rows } = await PlanAuditLog.findAndCountAll({
        where: whereClause,
        order: [['created_at', 'DESC']],
        limit: limitNum,
        offset,
      });

      const formattedRows = rows.map(r => {
        const d = diff(r.before, r.after);
        const changedKeys = Object.keys(d.after || {});
        const summary = changedKeys.length > 0
          ? changedKeys.slice(0, 5).join(', ')
          : r.action;

        return {
          id: r.id,
          created_at: r.created_at,
          entity: r.entity,
          entity_id: r.entity_id,
          action: r.action,
          username: r.username || 'System',
          summary,
        };
      });

      return res.json({
        data: formattedRows,
        meta: {
          total: count,
          page: pageNum,
          limit: limitNum,
          total_pages: Math.ceil(count / limitNum) || 1,
        },
      });
    } catch (err) {
      return handleError(res, err, 'getAudit');
    }
  },

  /**
   * GET /api/planning/cycles/:id/audit/:logId
   */
  async getAuditDetail(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const logId = req.params.logId;

      const scope = req?.planningScope;
      const user = req?.user;
      const isAdmin = (scope && scope.is_admin) || (user && user.role === 'admin');
      if (!isAdmin) {
        return res.status(403).json({
          message: 'Access denied. Audit logs require admin privileges.',
          code: 'FORBIDDEN',
        });
      }

      const log = await PlanAuditLog.findOne({
        where: { id: logId, cycle_id: cycleId },
      });

      if (!log) {
        return res.status(404).json({ message: 'Audit log entry not found', code: 'NOT_FOUND' });
      }

      return res.json({ data: log });
    } catch (err) {
      return handleError(res, err, 'getAuditDetail');
    }
  },
};

module.exports = reportController;
