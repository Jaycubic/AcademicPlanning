// server/controllers/planning/ownerController.js
'use strict';

const { Op } = require('sequelize');
const { PlanCourseOwner } = require('../../../../models/planning');
const Department = require('../../../../models/Department');
const School = require('../../../../models/School');
const Area = require('../../../../models/Area');
const { logAudit } = require('../../../../service/planning/auditLogger');

/**
 * Resolves FK IDs for department, school, area against database entities using lower(trim()).
 * @param {string} departmentName
 * @param {string} schoolName
 * @param {string} areaName
 * @returns {Promise<{ department_id: number|null, school_id: number|null, area_id: number|null, warnings: string[] }>}
 */
async function resolveOwnerIds(departmentName, schoolName, areaName) {
  const warnings = [];
  let department_id = null;
  let school_id = null;
  let area_id = null;

  if (departmentName) {
    const deptNorm = String(departmentName).trim().toLowerCase();
    const depts = await Department.findAll({ raw: true });
    const match = depts.find(d => d.description && d.description.trim().toLowerCase() === deptNorm);
    if (match) {
      department_id = match.id;
    } else {
      warnings.push(`Department "${departmentName}" could not be resolved to an app.department record`);
    }
  }

  if (schoolName) {
    const schoolNorm = String(schoolName).trim().toLowerCase();
    const schools = await School.findAll({ raw: true });
    const match = schools.find(s => s.description && s.description.trim().toLowerCase() === schoolNorm);
    if (match) {
      school_id = match.id;
    } else {
      warnings.push(`School "${schoolName}" could not be resolved to an app.school record`);
    }
  }

  if (areaName) {
    const areaNorm = String(areaName).trim().toLowerCase();
    const areas = await Area.findAll({ raw: true });
    const match = areas.find(a => a.name && a.name.trim().toLowerCase() === areaNorm);
    if (match) {
      area_id = match.id;
    } else {
      warnings.push(`Area "${areaName}" could not be resolved to an app.area record`);
    }
  }

  return { department_id, school_id, area_id, warnings };
}

const ownerController = {
  /**
   * GET /api/planning/course-owners
   * Paginated list of course owners with optional search and filter.
   */
  async listOwners(req, res) {
    try {
      const { q, department, unresolved, page = 1, limit = 50 } = req.query;
      const offset = (Math.max(1, parseInt(page, 10)) - 1) * parseInt(limit, 10);
      const parsedLimit = Math.min(200, Math.max(1, parseInt(limit, 10)));

      const whereConditions = [];
      if (q) {
        whereConditions.push({
          [Op.or]: [
            { course_code: { [Op.iLike]: `%${q.trim()}%` } },
            { area: { [Op.iLike]: `%${q.trim()}%` } },
            { department: { [Op.iLike]: `%${q.trim()}%` } },
            { school: { [Op.iLike]: `%${q.trim()}%` } },
          ],
        });
      }
      if (department) {
        whereConditions.push({ department: { [Op.iLike]: `%${department.trim()}%` } });
      }
      if (unresolved === 'true') {
        whereConditions.push({
          [Op.or]: [
            { department_id: null },
            { school_id: null },
          ],
        });
      } else if (unresolved === 'false') {
        whereConditions.push({
          department_id: { [Op.ne]: null },
          school_id: { [Op.ne]: null },
        });
      }

      const where = whereConditions.length > 0 ? { [Op.and]: whereConditions } : {};

      const { count, rows } = await PlanCourseOwner.findAndCountAll({
        where,
        order: [['course_code', 'ASC']],
        limit: parsedLimit,
        offset,
      });

      return res.json({
        data: rows,
        meta: {
          total: count,
          page: parseInt(page, 10),
          limit: parsedLimit,
          totalPages: Math.ceil(count / parsedLimit),
        },
      });
    } catch (err) {
      console.error('[ownerController.listOwners]', err);
      return res.status(500).json({ message: 'Failed to fetch course owners', code: 'SERVER_ERROR', details: err.message });
    }
  },

  /**
   * PUT /api/planning/course-owners/:courseCode
   * Upserts single course owner and resolves IDs.
   */
  async upsertOwner(req, res) {
    try {
      const courseCode = String(req.params.courseCode).trim().toUpperCase();
      const { area, department, school, source = 'MANUAL' } = req.body;

      if (!area || !department || !school) {
        return res.status(400).json({
          message: 'area, department, and school are required',
          code: 'VALIDATION_ERROR',
        });
      }

      const { department_id, school_id, area_id, warnings } = await resolveOwnerIds(department, school, area);

      const existing = await PlanCourseOwner.findOne({ where: { course_code: courseCode } });
      const before = existing ? existing.toJSON() : null;

      const [owner] = await PlanCourseOwner.upsert({
        course_code: courseCode,
        area: String(area).trim(),
        department: String(department).trim(),
        school: String(school).trim(),
        area_id,
        department_id,
        school_id,
        source: source || 'MANUAL',
        updated_at: new Date(),
      });

      await logAudit({
        cycleId: null,
        entity: 'COURSE_OWNER',
        entityId: courseCode,
        action: existing ? 'UPDATE' : 'CREATE',
        before,
        after: owner.toJSON(),
        user: req.user,
      });

      const { PlanOffering } = require('../../../../models/planning');
      const affects_offerings = await PlanOffering.count({ where: { course_code: courseCode, status: 'ACTIVE' } }).catch(() => 0);

      return res.json({
        data: owner,
        warnings,
        affects_offerings,
        needs_demand_rerun: true,
      });
    } catch (err) {
      console.error('[ownerController.upsertOwner]', err);
      return res.status(500).json({ message: 'Failed to save course owner', code: 'SERVER_ERROR', details: err.message });
    }
  },

  /**
   * DELETE /api/planning/course-owners/:courseCode
   * Removes manual course owner override.
   */
  async deleteOwner(req, res) {
    try {
      const courseCode = String(req.params.courseCode || req.params.code).trim().toUpperCase();
      const existing = await PlanCourseOwner.findOne({ where: { course_code: courseCode } });
      if (existing) {
        const before = existing.toJSON();
        await PlanCourseOwner.destroy({ where: { course_code: courseCode } });
        await logAudit({
          cycleId: null,
          entity: 'COURSE_OWNER',
          entityId: courseCode,
          action: 'DELETE',
          before,
          after: null,
          user: req.user,
        });
      }
      return res.json({ success: true, message: `Owner override removed for ${courseCode}` });
    } catch (err) {
      console.error('[ownerController.deleteOwner]', err);
      return res.status(500).json({ message: 'Failed to delete course owner', code: 'SERVER_ERROR', details: err.message });
    }
  },

  /**
   * POST /api/planning/course-owners/bulk
   * Bulk upserts course owners.
   */
  async bulkUpsertOwners(req, res) {
    try {
      const { owners = [] } = req.body;
      if (!Array.isArray(owners) || owners.length === 0) {
        return res.status(400).json({ message: 'owners must be a non-empty array', code: 'VALIDATION_ERROR' });
      }

      const results = [];
      const allWarnings = [];

      for (const item of owners) {
        const courseCode = String(item.course_code || '').trim().toUpperCase();
        if (!courseCode || !item.area || !item.department || !item.school) {
          allWarnings.push(`Skipped row with missing fields: ${JSON.stringify(item)}`);
          continue;
        }

        const { department_id, school_id, area_id, warnings } = await resolveOwnerIds(
          item.department,
          item.school,
          item.area
        );

        if (warnings.length > 0) {
          allWarnings.push(...warnings.map(w => `[${courseCode}] ${w}`));
        }

        const [saved] = await PlanCourseOwner.upsert({
          course_code: courseCode,
          area: String(item.area).trim(),
          department: String(item.department).trim(),
          school: String(item.school).trim(),
          area_id,
          department_id,
          school_id,
          source: item.source || 'MANUAL',
          updated_at: new Date(),
        });

        results.push(saved);
      }

      await logAudit({
        cycleId: null,
        entity: 'COURSE_OWNER',
        entityId: 'BULK',
        action: 'BULK_UPSERT',
        after: { count: results.length },
        user: req.user,
      });

      return res.json({
        data: results,
        warnings: allWarnings,
      });
    } catch (err) {
      console.error('[ownerController.bulkUpsertOwners]', err);
      return res.status(500).json({ message: 'Failed to bulk upsert course owners', code: 'SERVER_ERROR', details: err.message });
    }
  },
};

module.exports = ownerController;
