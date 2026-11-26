// server/controllers/planning/gridController.js
'use strict';

const sequelize = require('../../../../config/connection');
const { PlanCycle, PlanOffering, PlanAuditLog } = require('../../../../models/planning');
const permissionGate = require('../../../../service/planning/permissionGate');
const { buildOfferingsQuery, buildSectionsQuery, buildUniqueQuery } = require('../../../../service/planning/gridQueryBuilder');
const rustPlanningProxy = require('../../../../service/planning/rustPlanningProxy');
const { diff } = require('../../../../service/planning/auditLogger');

/**
 * Fetches a single section row in exact 2.2 Excel-shaped format.
 * @param {number} sectionPk
 * @returns {Promise<object|null>}
 */
async function fetchSectionRow(sectionPk) {
  const sql = `
    SELECT 
      sec.id AS section_pk,
      sec.offering_id,
      c.academic_year,
      sec.batch,
      sec.semester,
      sec.course_code,
      o.course_title,
      o.credits::float8 AS credits,
      sec.section_id,
      sec.capacity,
      sec.enrolled,
      COALESCE(sec.major_attribute, o.major_attribute) AS major,
      COALESCE(sec.minor_attribute, o.minor_attribute) AS minor,
      o.area,
      o.department,
      o.school,
      o.department_id,
      CASE 
        WHEN p.id IS NOT NULL THEN
          json_build_object(
            'faculty_id', p.faculty_id,
            'name', COALESCE(pf_fac.name, p.faculty_name_raw),
            'type', p.employment_type,
            'credits', p.credits::float8,
            'is_tbd', p.is_tbd,
            'is_new', p.is_new
          )
        ELSE NULL
      END AS pf,
      CASE 
        WHEN s.id IS NOT NULL THEN
          json_build_object(
            'faculty_id', s.faculty_id,
            'name', COALESCE(sf_fac.name, s.faculty_name_raw),
            'type', s.employment_type,
            'credits', s.credits::float8,
            'is_tbd', s.is_tbd,
            'is_new', s.is_new
          )
        ELSE NULL
      END AS sf,
      (COALESCE(p.credits, 0) + COALESCE(s.credits, 0))::float8 AS total_faculty_credits,
      CASE 
        WHEN p.id IS NOT NULL THEN
          ((COALESCE(p.credits, 0) + COALESCE(s.credits, 0)) = o.credits)
        ELSE NULL
      END AS credits_ok,
      sec.remark,
      sec.is_merged,
      sec.merged_letters,
      sec.locked,
      sec.source,
      sec.status,
      sec.updated_at
    FROM app.plan_section sec
    JOIN app.plan_offering o ON o.id = sec.offering_id
    JOIN app.plan_cycle c ON c.id = sec.cycle_id
    LEFT JOIN app.plan_section_faculty p ON p.section_pk = sec.id AND p.role = 'PRIMARY'
    LEFT JOIN app.faculty pf_fac ON pf_fac.id = p.faculty_id
    LEFT JOIN app.plan_section_faculty s ON s.section_pk = sec.id AND s.role = 'SECONDARY'
    LEFT JOIN app.faculty sf_fac ON sf_fac.id = s.faculty_id
    WHERE sec.id = :sectionPk
    LIMIT 1
  `;

  const rows = await sequelize.query(sql, {
    replacements: { sectionPk: parseInt(sectionPk, 10) },
    type: sequelize.QueryTypes.SELECT,
  });

  return rows[0] || null;
}

const gridController = {
  /**
   * 2.1 GET /cycles/:id/offerings
   */
  async getOfferings(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ code: 'NOT_FOUND', message: `Cycle ${cycleId} not found` });
      }

      permissionGate.assert(req, { action: 'GRID_READ', cycle });

      const { dataSql, countSql, replacements, limit, page } = buildOfferingsQuery({
        cycleId,
        query: req.query,
        req,
      });

      const [data, countRows] = await Promise.all([
        sequelize.query(dataSql, { replacements, type: sequelize.QueryTypes.SELECT }),
        sequelize.query(countSql, { replacements, type: sequelize.QueryTypes.SELECT }),
      ]);

      const totalsRow = countRows[0] || { total: 0, demand: 0, capacity: 0, sections: 0 };
      const total = parseInt(totalsRow.total, 10) || 0;
      const pages = Math.ceil(total / limit) || 1;

      return res.status(200).json({
        data,
        meta: {
          page,
          pages,
          total,
          totals: {
            demand: parseInt(totalsRow.demand, 10) || 0,
            capacity: parseInt(totalsRow.capacity, 10) || 0,
            sections: parseInt(totalsRow.sections, 10) || 0,
          },
        },
      });
    } catch (err) {
      const status = err.http || 500;
      return res.status(status).json({
        code: err.code || 'INTERNAL_ERROR',
        message: err.message,
      });
    }
  },

  /**
   * 2.2 GET /cycles/:id/sections
   */
  async getSections(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ code: 'NOT_FOUND', message: `Cycle ${cycleId} not found` });
      }

      permissionGate.assert(req, { action: 'GRID_READ', cycle });

      const { dataSql, countSql, replacements, limit, page } = buildSectionsQuery({
        cycleId,
        query: req.query,
        req,
      });

      const [data, countRows] = await Promise.all([
        sequelize.query(dataSql, { replacements, type: sequelize.QueryTypes.SELECT }),
        sequelize.query(countSql, { replacements, type: sequelize.QueryTypes.SELECT }),
      ]);

      const totalsRow = countRows[0] || { sections: 0, credits: 0, capacity: 0, tbd_primary: 0, missing_primary: 0 };
      const totalSections = parseInt(totalsRow.sections, 10) || 0;
      const pages = Math.ceil(totalSections / limit) || 1;

      return res.status(200).json({
        data,
        meta: {
          page,
          pages,
          total: totalSections,
          totals: {
            total: totalSections,
            sections: totalSections,
            credits: parseFloat(totalsRow.credits) || 0,
            capacity: parseInt(totalsRow.capacity, 10) || 0,
            tbd: parseInt(totalsRow.tbd_primary, 10) || 0,
            tbd_primary: parseInt(totalsRow.tbd_primary, 10) || 0,
            missing_pf: parseInt(totalsRow.missing_primary, 10) || 0,
            missing_primary: parseInt(totalsRow.missing_primary, 10) || 0,
          },
        },
      });
    } catch (err) {
      const status = err.http || 500;
      return res.status(status).json({
        code: err.code || 'INTERNAL_ERROR',
        message: err.message,
      });
    }
  },

  /**
   * 2.3 GET /cycles/:id/sections/unique?column=
   */
  async getUniqueSections(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ code: 'NOT_FOUND', message: `Cycle ${cycleId} not found` });
      }

      permissionGate.assert(req, { action: 'GRID_READ', cycle });

      const column = req.query.column;
      const search = req.query.search || '';

      const queryObj = buildUniqueQuery({
        cycleId,
        column,
        search,
        req,
      });

      if (!queryObj) {
        return res.status(400).json({
          code: 'VALIDATION',
          message: `Unknown or disallowed unique column: '${column}'. Allowed: {batch, semester, department, school, area, source, employment_type}`,
        });
      }

      const rows = await sequelize.query(queryObj.sql, {
        replacements: queryObj.replacements,
        type: sequelize.QueryTypes.SELECT,
      });

      const data = rows.map(r => r.val).filter(v => v !== null && v !== undefined && String(v).trim() !== '');

      return res.status(200).json({ data });
    } catch (err) {
      const status = err.http || 500;
      return res.status(status).json({
        code: err.code || 'INTERNAL_ERROR',
        message: err.message,
      });
    }
  },

  /**
   * 2.4 GET /offerings/:id
   */
  async getOffering(req, res) {
    try {
      const offeringId = parseInt(req.params.id, 10);
      const offering = await PlanOffering.findByPk(offeringId);
      if (!offering) {
        return res.status(404).json({ code: 'NOT_FOUND', message: `Offering ${offeringId} not found` });
      }

      const cycle = await PlanCycle.findByPk(offering.cycle_id);
      permissionGate.assert(req, { action: 'GRID_READ', cycle, departmentId: offering.department_id });

      // Sections in 2.2 shape
      const sectionsSql = `
        SELECT 
          sec.id AS section_pk,
          sec.offering_id,
          c.academic_year,
          sec.batch,
          sec.semester,
          sec.course_code,
          o.course_title,
          o.credits::float8 AS credits,
          sec.section_id,
          sec.capacity,
          sec.enrolled,
          COALESCE(sec.major_attribute, o.major_attribute) AS major,
          COALESCE(sec.minor_attribute, o.minor_attribute) AS minor,
          o.area,
          o.department,
          o.school,
          o.department_id,
          CASE 
            WHEN p.id IS NOT NULL THEN
              json_build_object(
                'faculty_id', p.faculty_id,
                'name', COALESCE(pf_fac.name, p.faculty_name_raw),
                'type', p.employment_type,
                'credits', p.credits::float8,
                'is_tbd', p.is_tbd,
                'is_new', p.is_new
              )
            ELSE NULL
          END AS pf,
          CASE 
            WHEN s.id IS NOT NULL THEN
              json_build_object(
                'faculty_id', s.faculty_id,
                'name', COALESCE(sf_fac.name, s.faculty_name_raw),
                'type', s.employment_type,
                'credits', s.credits::float8,
                'is_tbd', s.is_tbd,
                'is_new', s.is_new
              )
            ELSE NULL
          END AS sf,
          (COALESCE(p.credits, 0) + COALESCE(s.credits, 0))::float8 AS total_faculty_credits,
          CASE 
            WHEN p.id IS NOT NULL THEN
              ((COALESCE(p.credits, 0) + COALESCE(s.credits, 0)) = o.credits)
            ELSE NULL
          END AS credits_ok,
          sec.remark,
          sec.is_merged,
          sec.merged_letters,
          sec.locked,
          sec.source,
          sec.status,
          sec.updated_at
        FROM app.plan_section sec
        JOIN app.plan_offering o ON o.id = sec.offering_id
        JOIN app.plan_cycle c ON c.id = sec.cycle_id
        LEFT JOIN app.plan_section_faculty p ON p.section_pk = sec.id AND p.role = 'PRIMARY'
        LEFT JOIN app.faculty pf_fac ON pf_fac.id = p.faculty_id
        LEFT JOIN app.plan_section_faculty s ON s.section_pk = sec.id AND s.role = 'SECONDARY'
        LEFT JOIN app.faculty sf_fac ON sf_fac.id = s.faculty_id
        WHERE sec.offering_id = :offeringId
        ORDER BY sec.seq ASC, sec.id ASC
      `;

      const sections = await sequelize.query(sectionsSql, {
        replacements: { offeringId },
        type: sequelize.QueryTypes.SELECT,
      });

      // Capacity source
      const policySourceSql = `
        SELECT 
          CASE
            WHEN pol_bc.id IS NOT NULL THEN 'POLICY_BATCH_COURSE'
            WHEN pol_c.id IS NOT NULL THEN 'POLICY_COURSE'
            WHEN pol_a.id IS NOT NULL THEN 'POLICY_AREA'
            ELSE 'CYCLE_DEFAULT'
          END AS capacity_source
        FROM (SELECT 1) _dummy
        LEFT JOIN app.plan_course_policy pol_bc 
          ON pol_bc.cycle_id = :cycleId 
          AND pol_bc.batch = :batch 
          AND pol_bc.course_code = :courseCode 
          AND pol_bc.capacity > 0
        LEFT JOIN app.plan_course_policy pol_c 
          ON pol_c.cycle_id = :cycleId 
          AND (pol_c.batch IS NULL OR pol_c.batch = '') 
          AND pol_c.course_code = :courseCode 
          AND pol_c.capacity > 0
        LEFT JOIN app.plan_course_policy pol_a 
          ON pol_a.cycle_id = :cycleId 
          AND (pol_a.course_code IS NULL OR pol_a.course_code = '') 
          AND LOWER(TRIM(pol_a.area)) = LOWER(TRIM(:area)) 
          AND pol_a.capacity > 0
        LIMIT 1
      `;

      const capSourceRow = await sequelize.query(policySourceSql, {
        replacements: {
          cycleId: offering.cycle_id,
          batch: offering.batch,
          courseCode: offering.course_code,
          area: offering.area || '',
        },
        type: sequelize.QueryTypes.SELECT,
      });

      const capacitySource = capSourceRow[0]?.capacity_source || 'CYCLE_DEFAULT';

      // Call Rust /v1/sectioning/plan for preview_sizes
      let previewSizes = [];
      const effectiveCap = offering.capacity_resolved || cycle?.default_capacity || 40;
      const ratioPct = Math.round((cycle?.min_tail_ratio || 0.75) * 100);
      const strategy = cycle?.sectioning_strategy || 'FILL_THEN_REBALANCE';

      try {
        const planResp = await rustPlanningProxy.plan([
          {
            key: String(offering.id),
            enrolled: offering.demand_count || 0,
            cap: effectiveCap,
            ratio_pct: ratioPct,
            strategy,
          },
        ]);
        previewSizes = planResp?.items?.[0]?.sizes || [];
      } catch (rustErr) {
        console.warn(`[getOffering] Rust plan preview unavailable: ${rustErr.message}`);
        previewSizes = [];
      }

      return res.status(200).json({
        offering: offering.toJSON(),
        sections,
        capacity_source: capacitySource,
        preview_sizes: previewSizes,
      });
    } catch (err) {
      const status = err.http || 500;
      return res.status(status).json({
        code: err.code || 'INTERNAL_ERROR',
        message: err.message,
      });
    }
  },

  /**
   * 2.5 GET /sections/:pk/history
   */
  async getSectionHistory(req, res) {
    try {
      const sectionPk = parseInt(req.params.pk, 10);
      const section = await sequelize.query('SELECT cycle_id, offering_id FROM app.plan_section WHERE id = :pk LIMIT 1', {
        replacements: { pk: sectionPk },
        type: sequelize.QueryTypes.SELECT,
      });

      if (!section || section.length === 0) {
        return res.status(404).json({ code: 'NOT_FOUND', message: `Section ${sectionPk} not found` });
      }

      const cycle = await PlanCycle.findByPk(section[0].cycle_id);
      permissionGate.assert(req, { action: 'GRID_READ', cycle });

      const logs = await PlanAuditLog.findAll({
        where: {
          entity: 'SECTION',
          entity_id: String(sectionPk),
        },
        order: [['created_at', 'DESC']],
        limit: 50,
      });

      const data = logs.map(l => {
        const row = l.toJSON();
        return {
          ...row,
          diff: diff(row.before, row.after),
        };
      });

      return res.status(200).json({ data });
    } catch (err) {
      const status = err.http || 500;
      return res.status(status).json({
        code: err.code || 'INTERNAL_ERROR',
        message: err.message,
      });
    }
  },

  fetchSectionRow,
};

module.exports = gridController;
