// server/controllers/planning/ownershipController.js
'use strict';

const { Op, QueryTypes } = require('sequelize');
const sequelize = require('../../../../config/connection');
const {
  PlanCycle,
  PlanOffering,
  PlanCourseOwner,
  PlanMasterAlias,
} = require('../../../../models/planning');
const Department = require('../../../../models/Department');
const School = require('../../../../models/School');
const Area = require('../../../../models/Area');
const { normName } = require('../../../../service/planning/ownership/nameNorm');
const { deriveAll, buildMasterLookups } = require('../../../../service/planning/ownership/ownerDeriver');
const {
  loadMasters,
  loadAnnexureRows,
  getDerivedOwnershipMap,
  getOwnershipSummary,
} = require('../../../../service/planning/ownership/ownershipQueries');
const { resolveOwner } = require('../../../../service/planning/ownerResolver');
const { logAudit } = require('../../../../service/planning/auditLogger');
const { getCycleAcademicYear } = require('../../../../service/planning/planningConfig');

const ownershipController = {
  /**
   * GET /api/planning/cycles/:id/ownership/summary
   * Returns ownership counts, method breakdowns, and unmapped names.
   */
  async getSummary(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ message: 'Cycle not found', code: 'NOT_FOUND' });
      }

      const summary = await getOwnershipSummary(cycle);
      return res.json({
        data: summary,
        ...summary,
      });
    } catch (err) {
      console.error('[ownershipController.getSummary]', err);
      return res.status(500).json({
        message: 'Failed to get ownership summary',
        code: 'SERVER_ERROR',
        details: err.message,
      });
    }
  },

  /**
   * GET /api/planning/cycles/:id/ownership?status=attention|unresolved|ambiguous|overridden|all&q=&page=&limit=
   * List courses with derived ownership status, candidates, and overrides.
   */
  async listOwnership(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ message: 'Cycle not found', code: 'NOT_FOUND' });
      }

      const {
        status = 'attention',
        q = '',
        page = 1,
        limit = 50,
      } = req.query;

      const pageNum = Math.max(1, parseInt(page, 10) || 1);
      const limitNum = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
      const prefer_ay = getCycleAcademicYear(cycle);

      // 1. Fetch offering counts for this cycle
      const cycleOfferings = await sequelize.query(
        `SELECT upper(trim(course_code)) AS course_code,
                COUNT(*)                  AS offerings_count
         FROM app.plan_offering
         WHERE cycle_id = :cycleId AND status = 'ACTIVE'
         GROUP BY upper(trim(course_code))`,
        {
          replacements: { cycleId },
          type: QueryTypes.SELECT,
        }
      );

      const offeringMap = new Map();
      for (const o of cycleOfferings) {
        offeringMap.set(o.course_code, parseInt(o.offerings_count || '0', 10));
      }

      // 2. Load masters and annexure derivation
      const masters = await loadMasters();
      const annexureRows = await loadAnnexureRows();
      const derivedMap = deriveAll(annexureRows, masters, { prefer_ay });

      // Determine courses to include
      let courseCodes = [];
      if (offeringMap.size > 0) {
        courseCodes = Array.from(offeringMap.keys());
      } else {
        courseCodes = Array.from(derivedMap.keys());
      }

      // 3. Filter items
      const queryNorm = q.trim().toLowerCase();
      const items = [];

      for (const code of courseCodes) {
        const item = derivedMap.get(code) || {
          course_code: code,
          department_id: null,
          department: null,
          school_id: null,
          school: null,
          area_id: null,
          area: null,
          method: null,
          confidence: null,
          ambiguous: false,
          unresolved: true,
          reason: 'NO_ANNEXURE_ROWS',
          candidates: [],
          override: null,
        };

        // Status filter
        let statusMatch = false;
        switch (status) {
          case 'attention':
            statusMatch = item.unresolved || item.ambiguous;
            break;
          case 'unresolved':
            statusMatch = item.unresolved;
            break;
          case 'ambiguous':
            statusMatch = Boolean(item.ambiguous);
            break;
          case 'overridden':
            statusMatch = item.method === 'MANUAL' || Boolean(item.override);
            break;
          case 'all':
          default:
            statusMatch = true;
            break;
        }

        if (!statusMatch) continue;

        // Search query filter
        if (queryNorm) {
          const matchCode = code.toLowerCase().includes(queryNorm);
          const matchDept = (item.department || '').toLowerCase().includes(queryNorm);
          const matchSchool = (item.school || '').toLowerCase().includes(queryNorm);
          const matchArea = (item.area || '').toLowerCase().includes(queryNorm);
          const matchCandidates = (item.candidates || []).some(c =>
            (c.department_text || '').toLowerCase().includes(queryNorm) ||
            (c.area_text || '').toLowerCase().includes(queryNorm)
          );

          if (!matchCode && !matchDept && !matchSchool && !matchArea && !matchCandidates) {
            continue;
          }
        }

        items.push({
          course_code: item.course_code,
          department_id: item.department_id,
          department: item.department,
          school_id: item.school_id,
          school: item.school,
          area_id: item.area_id,
          area: item.area,
          method: item.method,
          confidence: item.confidence,
          ambiguous: Boolean(item.ambiguous),
          unresolved: Boolean(item.unresolved),
          reason: item.reason,
          candidates: item.candidates || [],
          override: item.override || null,
          offerings: offeringMap.get(item.course_code) || 0,
          flags: item.flags || {},
        });
      }

      // Sort: unresolved first, then ambiguous, then code ASC
      items.sort((a, b) => {
        if (a.unresolved !== b.unresolved) return a.unresolved ? -1 : 1;
        if (a.ambiguous !== b.ambiguous) return a.ambiguous ? -1 : 1;
        return a.course_code.localeCompare(b.course_code);
      });

      const total = items.length;
      const offset = (pageNum - 1) * limitNum;
      const paginated = items.slice(offset, offset + limitNum);

      return res.json({
        data: paginated,
        meta: {
          total,
          page: pageNum,
          limit: limitNum,
          totalPages: Math.ceil(total / limitNum) || 1,
        },
      });
    } catch (err) {
      console.error('[ownershipController.listOwnership]', err);
      return res.status(500).json({
        message: 'Failed to list course ownerships',
        code: 'SERVER_ERROR',
        details: err.message,
      });
    }
  },

  /**
   * PUT /api/planning/course-owners/:code
   * Admin manual override. Upserts source='MANUAL', derives school from department.
   */
  async upsertOverride(req, res) {
    try {
      const code = String(req.params.code || req.params.courseCode).trim().toUpperCase();
      const { department_id, area_id, area, department, note } = req.body;

      if (!department_id && !department) {
        return res.status(400).json({
          message: 'department_id or department is required',
          code: 'VALIDATION_ERROR',
        });
      }

      // Find department
      let dept = null;
      if (department_id) {
        dept = await Department.findByPk(department_id);
      } else if (department) {
        const norm = normName(department);
        const depts = await Department.findAll({ raw: true });
        dept = depts.find(d => normName(d.description) === norm);
      }

      if (!dept) {
        return res.status(400).json({
          message: `Department could not be found`,
          code: 'VALIDATION_ERROR',
        });
      }

      // Derive school from department
      let school = null;
      if (dept.school_id) {
        school = await School.findByPk(dept.school_id);
      }

      // Resolve area
      let areaRecord = null;
      let finalAreaName = area || null;
      if (area_id) {
        areaRecord = await Area.findByPk(area_id);
        if (areaRecord) finalAreaName = areaRecord.name;
      }

      const existing = await PlanCourseOwner.findOne({ where: { course_code: code } });
      const before = existing ? existing.toJSON() : null;

      const [owner] = await PlanCourseOwner.upsert({
        course_code: code,
        department_id: dept.id,
        department: dept.description,
        school_id: school ? school.id : null,
        school: school ? school.description : null,
        area_id: areaRecord ? areaRecord.id : (area_id || null),
        area: finalAreaName,
        source: 'MANUAL',
        updated_at: new Date(),
      });

      const affectsOfferings = await PlanOffering.count({
        where: { course_code: code, status: 'ACTIVE' },
      });

      await logAudit({
        cycleId: null,
        entity: 'COURSE_OWNER',
        entityId: code,
        action: existing ? 'UPDATE' : 'CREATE',
        before,
        after: owner.toJSON ? owner.toJSON() : owner,
        user: req.user,
      });

      return res.json({
        data: owner,
        affects_offerings: affectsOfferings,
        needs_demand_rerun: true,
      });
    } catch (err) {
      console.error('[ownershipController.upsertOverride]', err);
      return res.status(500).json({
        message: 'Failed to save owner override',
        code: 'SERVER_ERROR',
        details: err.message,
      });
    }
  },

  /**
   * DELETE /api/planning/course-owners/:code
   * Removes manual override.
   */
  async deleteOverride(req, res) {
    try {
      const code = String(req.params.code || req.params.courseCode).trim().toUpperCase();
      const existing = await PlanCourseOwner.findOne({ where: { course_code: code } });
      if (existing) {
        const before = existing.toJSON();
        await PlanCourseOwner.destroy({ where: { course_code: code } });

        await logAudit({
          cycleId: null,
          entity: 'COURSE_OWNER',
          entityId: code,
          action: 'DELETE',
          before,
          after: null,
          user: req.user,
        });
      }

      return res.json({
        success: true,
        message: `Override removed for ${code}`,
      });
    } catch (err) {
      console.error('[ownershipController.deleteOverride]', err);
      return res.status(500).json({
        message: 'Failed to delete course owner override',
        code: 'SERVER_ERROR',
        details: err.message,
      });
    }
  },

  /**
   * POST /api/planning/cycles/:id/ownership/apply
   * Re-resolves owner columns of existing offerings without re-running demand.
   * Skips offerings with flags.owner_locked = true.
   */
  async applyOwnership(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ message: 'Cycle not found', code: 'NOT_FOUND' });
      }

      const { course_codes } = req.body || {};
      const prefer_ay = getCycleAcademicYear(cycle);

      const where = { cycle_id: cycleId, status: 'ACTIVE' };
      if (Array.isArray(course_codes) && course_codes.length > 0) {
        where.course_code = course_codes.map(c => String(c).trim().toUpperCase());
      }

      const offerings = await PlanOffering.findAll({ where });
      const masters = await loadMasters();
      const annexureRows = await loadAnnexureRows();
      const derivedMap = deriveAll(annexureRows, masters, { prefer_ay });
      const lookups = buildMasterLookups(masters);

      let updatedCount = 0;
      let skippedCount = 0;

      const t = await sequelize.transaction();
      try {
        for (const off of offerings) {
          if (off.flags?.owner_locked === true) {
            skippedCount++;
            continue;
          }

          const code = off.course_code.toUpperCase();
          const resolved = resolveOwner({
            courseCode: code,
            ownersMap: lookups.overridesMap,
            derivedMap,
            lookups,
          });

          if (!resolved.unresolved) {
            await off.update({
              department_id: resolved.department_id,
              department: resolved.department,
              school_id: resolved.school_id,
              school: resolved.school,
              area_id: resolved.area_id,
              area: resolved.area,
              flags: {
                ...(off.flags || {}),
                owner_unresolved: false,
                owner_method: resolved.method,
                owner_ambiguous: Boolean(resolved.ambiguous),
              },
            }, { transaction: t });
            updatedCount++;
          } else {
            skippedCount++;
          }
        }
        await t.commit();
      } catch (err) {
        await t.rollback();
        throw err;
      }

      return res.json({
        success: true,
        updated_count: updatedCount,
        skipped_count: skippedCount,
      });
    } catch (err) {
      console.error('[ownershipController.applyOwnership]', err);
      return res.status(500).json({
        message: 'Failed to apply ownership to offerings',
        code: 'SERVER_ERROR',
        details: err.message,
      });
    }
  },

  /**
   * GET /api/planning/master-aliases
   * List all master aliases with target details.
   */
  async listMasterAliases(req, res) {
    try {
      let rows = [];
      try {
        rows = await PlanMasterAlias.findAll({ order: [['id', 'DESC']] });
      } catch (e) {
        rows = [];
      }

      const departments = await Department.findAll({ raw: true });
      const areas = await Area.findAll({ raw: true });

      const deptMap = new Map(departments.map(d => [d.id, d.description]));
      const areaMap = new Map(areas.map(a => [a.id, a.name]));

      const enriched = rows.map(r => {
        const item = r.toJSON ? r.toJSON() : r;
        let target_name = null;
        if (item.kind === 'DEPARTMENT') {
          target_name = deptMap.get(item.target_id) || `Department #${item.target_id}`;
        } else if (item.kind === 'AREA') {
          target_name = areaMap.get(item.target_id) || `Area #${item.target_id}`;
        }
        return {
          ...item,
          target_name,
        };
      });

      return res.json({ data: enriched });
    } catch (err) {
      console.error('[ownershipController.listMasterAliases]', err);
      return res.status(500).json({
        message: 'Failed to list master aliases',
        code: 'SERVER_ERROR',
        details: err.message,
      });
    }
  },

  /**
   * POST /api/planning/master-aliases
   * Creates or updates a master alias. Body: { kind, raw_text, target_id }
   */
  async createMasterAlias(req, res) {
    try {
      const { kind, raw_text, target_id } = req.body;
      const upperKind = String(kind || '').toUpperCase();

      if (!['DEPARTMENT', 'AREA'].includes(upperKind)) {
        return res.status(400).json({
          message: 'kind must be DEPARTMENT or AREA',
          code: 'VALIDATION_ERROR',
        });
      }

      if (!raw_text || !String(raw_text).trim()) {
        return res.status(400).json({
          message: 'raw_text is required',
          code: 'VALIDATION_ERROR',
        });
      }

      const targetIdNum = parseInt(target_id, 10);
      if (isNaN(targetIdNum)) {
        return res.status(400).json({
          message: 'Valid target_id is required',
          code: 'VALIDATION_ERROR',
        });
      }

      const aliasNorm = normName(raw_text);

      let record;
      try {
        const [saved] = await PlanMasterAlias.upsert({
          kind: upperKind,
          alias_norm: aliasNorm,
          raw_example: String(raw_text).trim(),
          target_id: targetIdNum,
          created_by: req.user?.id || null,
          created_at: new Date(),
        });
        record = saved;
      } catch (err) {
        // Fallback raw query if upsert has index syntax nuances
        const [rawRow] = await sequelize.query(
          `INSERT INTO app.plan_master_alias (kind, alias_norm, raw_example, target_id, created_by, created_at)
           VALUES (:kind, :alias_norm, :raw_example, :target_id, :created_by, NOW())
           ON CONFLICT (kind, alias_norm) DO UPDATE
           SET target_id = EXCLUDED.target_id, raw_example = EXCLUDED.raw_example
           RETURNING *`,
          {
            replacements: {
              kind: upperKind,
              alias_norm: aliasNorm,
              raw_example: String(raw_text).trim(),
              target_id: targetIdNum,
              created_by: req.user?.id || null,
            },
            type: QueryTypes.INSERT,
          }
        );
        record = rawRow && rawRow[0] ? rawRow[0] : { kind: upperKind, alias_norm: aliasNorm, target_id: targetIdNum };
      }

      return res.json({ data: record });
    } catch (err) {
      console.error('[ownershipController.createMasterAlias]', err);
      return res.status(500).json({
        message: 'Failed to create master alias',
        code: 'SERVER_ERROR',
        details: err.message,
      });
    }
  },

  /**
   * DELETE /api/planning/master-aliases/:id
   * Deletes a master alias by id.
   */
  async deleteMasterAlias(req, res) {
    try {
      const aliasId = parseInt(req.params.id, 10);
      await PlanMasterAlias.destroy({ where: { id: aliasId } });
      return res.json({ success: true, message: `Alias ${aliasId} removed` });
    } catch (err) {
      console.error('[ownershipController.deleteMasterAlias]', err);
      return res.status(500).json({
        message: 'Failed to delete master alias',
        code: 'SERVER_ERROR',
        details: err.message,
      });
    }
  },
};

module.exports = ownershipController;
