// server/controllers/planning/facultyController.js
'use strict';

const sequelize = require('../../../../config/connection');
const {
  PlanCycle,
  PlanOffering,
  PlanSection,
  PlanSectionFaculty,
  PlanFacultyAlias,
  PlanFeedbackIndex,
} = require('../../../../models/planning');
const Faculty = require('../../../../models/Faculty');
const Department = require('../../../../models/Department');
const permissionGate = require('../../../../service/planning/permissionGate');
const { normalizeName, splitJointNames } = require('../../../../service/planning/normalizers');
const { isActiveToken } = require('../../../../service/planning/activeFlag');
const { plannedLoad, loadRows } = require('../../../../service/planning/facultyLoad');
const { summarize } = require('../../../../service/planning/feedbackSummary');
const { checkStalenessAndEnqueue } = require('../../../../service/planning/feedbackIndex');
const { assignSectionFaculty, bulkAssign } = require('../../../../service/planning/facultyAssign');
const { addPlanningJob } = require('../../../../queues/planningQueue');

if (!Faculty.associations?.department && !Faculty.associations?.Department) {
  Faculty.belongsTo(Department, { foreignKey: 'department_id' });
  Department.hasMany(Faculty, { foreignKey: 'department_id' });
}

/**
 * Calculates Jaccard similarity between two names based on normalized tokens.
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function tokenJaccard(a, b) {
  const tokensA = new Set(normalizeName(a).split(' ').filter(Boolean));
  const tokensB = new Set(normalizeName(b).split(' ').filter(Boolean));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;

  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection++;
  }
  const union = new Set([...tokensA, ...tokensB]).size;
  return union > 0 ? intersection / union : 0;
}

const facultyController = {
  /**
   * 4.1 GET /api/planning/faculty/search
   * Autocomplete search for faculty members with workload & feedback summary.
   */
  async search(req, res) {
    try {
      permissionGate.assert(req, { action: 'FEEDBACK_READ' });
      const isStale = await checkStalenessAndEnqueue();

      const {
        q,
        scope = 'dept',
        department_id,
        cycle_id,
        include_inactive = 'false',
        limit = '15',
      } = req.query;

      if (!q || String(q).trim().length < 2) {
        return res.status(400).json({
          code: 'VALIDATION',
          message: 'Query parameter "q" must be at least 2 characters long.',
        });
      }

      const queryTerm = String(q).trim();
      const maxLimit = Math.min(parseInt(limit, 10) || 15, 30);
      const includeInactive = include_inactive === 'true' || include_inactive === true;

      const userScope = req.planningScope;
      const isAdmin = !!userScope?.is_admin;
      const userDeptIds = (userScope?.departments || []).map(d => Number(d.id));

      let targetDeptIds = null;
      if (scope === 'dept' && !isAdmin) {
        targetDeptIds = userDeptIds;
      }
      if (department_id) {
        const dId = parseInt(department_id, 10);
        targetDeptIds = targetDeptIds ? targetDeptIds.filter(id => id === dId) : [dId];
      }

      // Search matching faculty records
      const whereClause = {
        [sequelize.Sequelize.Op.or]: [
          { name: { [sequelize.Sequelize.Op.iLike]: `%${queryTerm}%` } },
          { employee_id: { [sequelize.Sequelize.Op.iLike]: `${queryTerm}%` } },
        ],
      };

      if (targetDeptIds && targetDeptIds.length > 0) {
        whereClause.department_id = { [sequelize.Sequelize.Op.in]: targetDeptIds };
      }

      const facultyList = await Faculty.findAll({
        where: whereClause,
        attributes: [
          'id',
          'employee_id',
          'name',
          'designation',
          'department_id',
          'area_id',
          'regular_visiting',
          'active',
          'workload',
        ],
        include: [{ model: Department, attributes: ['id', 'description'] }],
        raw: false,
        limit: 100, // get candidates to rank
      });

      // Filter inactive if not requested
      let filtered = facultyList;
      if (!includeInactive) {
        filtered = filtered.filter(f => isActiveToken(f.active));
      }

      // Ranking:
      // 1. Name starts with q
      // 2. Same department as department_id param
      // 3. Alphabetical
      const lowerQ = queryTerm.toLowerCase();
      const targetDId = department_id ? parseInt(department_id, 10) : null;

      filtered.sort((a, b) => {
        const aStarts = (a.name || '').toLowerCase().startsWith(lowerQ);
        const bStarts = (b.name || '').toLowerCase().startsWith(lowerQ);
        if (aStarts && !bStarts) return -1;
        if (!aStarts && bStarts) return 1;

        if (targetDId) {
          const aDept = a.department_id === targetDId;
          const bDept = b.department_id === targetDId;
          if (aDept && !bDept) return -1;
          if (!aDept && bDept) return 1;
        }

        return (a.name || '').localeCompare(b.name || '');
      });

      const slicedFaculty = filtered.slice(0, maxLimit);
      const facultyIds = slicedFaculty.map(f => f.id);

      // Load planned load if cycle_id provided
      let loadMap = new Map();
      let cycle = null;
      if (cycle_id && facultyIds.length > 0) {
        const cId = parseInt(cycle_id, 10);
        cycle = await PlanCycle.findByPk(cId);
        loadMap = await plannedLoad(cId, facultyIds);
      }

      // Load feedback index for all matched faculty in ONE query
      const normMap = new Map();
      const allNorms = new Set();

      for (const f of slicedFaculty) {
        const fn = normalizeName(f.name);
        if (fn) {
          normMap.set(f.id, [fn]);
          allNorms.add(fn);
        }
      }

      if (facultyIds.length > 0) {
        const aliases = await PlanFacultyAlias.findAll({
          where: { faculty_id: facultyIds },
          attributes: ['faculty_id', 'alias_norm'],
          raw: true,
        });
        for (const a of aliases) {
          if (normMap.has(a.faculty_id)) {
            normMap.get(a.faculty_id).push(a.alias_norm);
          } else {
            normMap.set(a.faculty_id, [a.alias_norm]);
          }
          allNorms.add(a.alias_norm);
        }
      }

      const feedbackRowsByNorm = new Map();
      if (allNorms.size > 0) {
        const feedbackRows = await PlanFeedbackIndex.findAll({
          where: {
            faculty_norm: Array.from(allNorms),
          },
          raw: true,
        });
        for (const r of feedbackRows) {
          if (!feedbackRowsByNorm.has(r.faculty_norm)) {
            feedbackRowsByNorm.set(r.faculty_norm, []);
          }
          feedbackRowsByNorm.get(r.faculty_norm).push(r);
        }
      }

      const rows = slicedFaculty.map(f => {
        const norms = normMap.get(f.id) || [];
        const combinedFeedbackRows = [];
        for (const n of norms) {
          const list = feedbackRowsByNorm.get(n) || [];
          combinedFeedbackRows.push(...list);
        }

        const summary = summarize(combinedFeedbackRows, cycle?.config || {});
        const planned = cycle_id ? (loadMap.get(f.id) || 0) : undefined;
        const workloadVal = f.workload !== null && f.workload !== undefined
          ? Number(f.workload)
          : (cycle?.workload_credits_per_faculty || 12);
        const isOver = planned !== undefined ? planned > workloadVal : false;

        return {
          id: f.id,
          employee_id: f.employee_id,
          name: f.name,
          designation: f.designation,
          department_id: f.department_id,
          department: f.department?.description || null,
          area: f.department?.description || null,
          employment_type: f.regular_visiting || 'Regular',
          active: isActiveToken(f.active),
          linked_alias: norms.length > 1,
          workload: workloadVal,
          ...(planned !== undefined ? { planned_load: planned, over: isOver } : {}),
          feedback: {
            band: summary.band,
            overall_avg: summary.overall?.avg || null,
            latest_avg: summary.latest?.avg || null,
            latest_term: summary.latest?.term || null,
            responses: summary.overall?.responses || 0,
            terms: summary.overall?.terms || 0,
            trend: summary.trend,
          },
        };
      });

      return res.json({
        data: rows,
        meta: {
          total: rows.length,
          feedback_stale: isStale,
        },
      });
    } catch (err) {
      console.error('[facultyController.search]', err);
      if (err.http) {
        return res.status(err.http).json({ code: err.code, message: err.message });
      }
      return res.status(500).json({ code: 'SERVER_ERROR', message: 'Failed to search faculty', details: err.message });
    }
  },

  /**
   * 4.2 GET /api/planning/faculty/:id/feedback-summary?terms=6
   * Full historical feedback summary for one faculty member.
   */
  async getFeedbackSummary(req, res) {
    try {
      permissionGate.assert(req, { action: 'FEEDBACK_READ' });
      const isStale = await checkStalenessAndEnqueue();

      const facultyId = parseInt(req.params.id, 10);
      const faculty = await Faculty.findByPk(facultyId, {
        include: [{ model: Department, attributes: ['id', 'description'] }],
      });

      if (!faculty) {
        return res.status(404).json({ code: 'FACULTY_NOT_FOUND', message: `Faculty ID ${facultyId} not found.` });
      }

      const termsParam = parseInt(req.query.terms, 10) || 6;

      // Collect norms (name + confirmed aliases)
      const norms = [normalizeName(faculty.name)].filter(Boolean);
      const aliases = await PlanFacultyAlias.findAll({
        where: { faculty_id: faculty.id },
        attributes: ['alias_norm'],
        raw: true,
      });
      for (const a of aliases) {
        if (!norms.includes(a.alias_norm)) norms.push(a.alias_norm);
      }

      let rows = [];
      if (norms.length > 0) {
        rows = await PlanFeedbackIndex.findAll({
          where: { faculty_norm: norms },
          raw: true,
        });
      }

      const summary = summarize(rows, {}, termsParam);

      return res.json({
        data: {
          faculty: {
            id: faculty.id,
            name: faculty.name,
            department: faculty.department?.description || null,
            designation: faculty.designation,
            employment_type: faculty.regular_visiting || 'Regular',
          },
          ...summary,
        },
        meta: {
          feedback_stale: isStale,
        },
      });
    } catch (err) {
      console.error('[facultyController.getFeedbackSummary]', err);
      if (err.http) {
        return res.status(err.http).json({ code: err.code, message: err.message });
      }
      return res.status(500).json({ code: 'SERVER_ERROR', message: 'Failed to retrieve feedback summary', details: err.message });
    }
  },

  /**
   * 4.3 GET /api/planning/faculty/:id/load?cycle_id=
   * Active section assignments & workload details for a faculty member.
   */
  async getLoad(req, res) {
    try {
      const facultyId = parseInt(req.params.id, 10);
      const cycleId = parseInt(req.query.cycle_id, 10);

      if (!cycleId) {
        return res.status(400).json({ code: 'VALIDATION', message: 'Query parameter "cycle_id" is required.' });
      }

      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ code: 'NOT_FOUND', message: `Cycle ${cycleId} not found.` });
      }

      permissionGate.assert(req, { action: 'GRID_READ', cycle });

      const faculty = await Faculty.findByPk(facultyId, {
        attributes: ['id', 'name', 'workload'],
      });

      if (!faculty) {
        return res.status(404).json({ code: 'NOT_FOUND', message: `Faculty ${facultyId} not found.` });
      }

      const rows = await loadRows(cycle.id, faculty.id);
      const loadMap = await plannedLoad(cycle.id, [faculty.id]);

      const planned = loadMap.get(faculty.id) || 0;
      const workload = faculty.workload !== null && faculty.workload !== undefined
        ? Number(faculty.workload)
        : (cycle.workload_credits_per_faculty || 12);
      const over = planned > workload;

      return res.json({
        data: {
          faculty_id: faculty.id,
          name: faculty.name,
          workload,
          planned,
          over,
          rows,
        },
      });
    } catch (err) {
      console.error('[facultyController.getLoad]', err);
      if (err.http) {
        return res.status(err.http).json({ code: err.code, message: err.message });
      }
      return res.status(500).json({ code: 'SERVER_ERROR', message: 'Failed to retrieve faculty load', details: err.message });
    }
  },

  /**
   * 4.4 GET /api/planning/courses/:courseCode/faculty-history?cycle_id=
   * History of faculty who taught this course code.
   */
  async getCourseFacultyHistory(req, res) {
    try {
      permissionGate.assert(req, { action: 'FEEDBACK_READ' });
      const { courseCode } = req.params;
      const cycleId = parseInt(req.query.cycle_id, 10);

      const normCode = String(courseCode).toUpperCase().replace(/\s+/g, '');

      // 1. Feedback index rows for this course code
      const indexRows = await PlanFeedbackIndex.findAll({
        where: {
          [sequelize.Sequelize.Op.or]: [
            { course_code: normCode },
            { course_offering: { [sequelize.Sequelize.Op.iLike]: `%${normCode}%` } },
          ],
        },
        raw: true,
      });

      // Group feedback rows by faculty_norm
      const normStats = new Map();
      for (const r of indexRows) {
        if (!normStats.has(r.faculty_norm)) {
          normStats.set(r.faculty_norm, {
            name_raw: r.faculty_name_raw,
            terms: new Set(),
            last_term: r.term,
            last_term_sort: r.term_sort,
            items: [],
            totalResponses: 0,
          });
        }
        const s = normStats.get(r.faculty_norm);
        s.terms.add(r.term);
        if (r.term_sort > s.last_term_sort) {
          s.last_term = r.term;
          s.last_term_sort = r.term_sort;
        }
        if (r.responses) s.totalResponses += Number(r.responses);
        if (r.instructor_avg) {
          s.items.push({ val: Number(r.instructor_avg), weight: Number(r.responses || 0) });
        }
      }

      // 2. Query prior cycle assignments if cycle given
      const priorAssignments = new Map();
      if (cycleId) {
        const cycle = await PlanCycle.findByPk(cycleId);
        if (cycle && cycle.prior_cycle_id) {
          const priorSections = await PlanSection.findAll({
            where: {
              cycle_id: cycle.prior_cycle_id,
              course_code: normCode,
              status: 'ACTIVE',
            },
            include: [{ model: PlanSectionFaculty, as: 'faculty' }],
          });

          for (const ps of priorSections) {
            for (const fac of ps.faculty || []) {
              const fName = fac.faculty_name_raw;
              const fNorm = normalizeName(fName);
              if (fNorm) {
                if (!priorAssignments.has(fNorm)) {
                  priorAssignments.set(fNorm, { times_assigned: 0, last_type: fac.employment_type });
                }
                priorAssignments.get(fNorm).times_assigned++;
              }
            }
          }
        }
      }

      // Load faculty records for all collected norms
      const allNorms = Array.from(new Set([...normStats.keys(), ...priorAssignments.keys()]));
      const facultyMatches = await Faculty.findAll({
        attributes: ['id', 'name', 'department_id', 'regular_visiting'],
        include: [{ model: Department, attributes: ['description'] }],
        raw: false,
      });

      const facultyByNorm = new Map();
      for (const f of facultyMatches) {
        const fn = normalizeName(f.name);
        if (fn && !facultyByNorm.has(fn)) {
          facultyByNorm.set(fn, f);
        }
      }

      const results = [];
      for (const norm of allNorms) {
        const fStat = normStats.get(norm);
        const pStat = priorAssignments.get(norm);
        const facRecord = facultyByNorm.get(norm);

        let weightedAvg = null;
        if (fStat && fStat.items.length > 0) {
          const totalW = fStat.items.reduce((acc, i) => acc + i.weight, 0);
          if (totalW > 0) {
            weightedAvg = Number((fStat.items.reduce((acc, i) => acc + (i.val * i.weight), 0) / totalW).toFixed(2));
          } else {
            weightedAvg = Number((fStat.items.reduce((acc, i) => acc + i.val, 0) / fStat.items.length).toFixed(2));
          }
        }

        results.push({
          faculty_id: facRecord?.id || null,
          name: facRecord?.name || fStat?.name_raw || 'Unknown',
          department: facRecord?.department?.description || null,
          name_only: !facRecord,
          terms: fStat ? fStat.terms.size : 0,
          last_term: fStat ? fStat.last_term : null,
          avg: weightedAvg,
          responses: fStat ? fStat.totalResponses : 0,
          prior_assigned: pStat?.times_assigned || 0,
        });
      }

      // Sort: has feedback avg desc, then terms desc
      results.sort((a, b) => {
        if (a.avg !== null && b.avg === null) return -1;
        if (a.avg === null && b.avg !== null) return 1;
        if (a.avg !== null && b.avg !== null && a.avg !== b.avg) return b.avg - a.avg;
        return b.terms - a.terms;
      });

      return res.json({ data: results.slice(0, 15) });
    } catch (err) {
      console.error('[facultyController.getCourseFacultyHistory]', err);
      if (err.http) {
        return res.status(err.http).json({ code: err.code, message: err.message });
      }
      return res.status(500).json({ code: 'SERVER_ERROR', message: 'Failed to retrieve course faculty history', details: err.message });
    }
  },

  /**
   * 4.5 PUT /api/planning/sections/:pk/faculty
   * The main faculty assignment write endpoint.
   */
  async setSectionFaculty(req, res) {
    try {
      const sectionPk = parseInt(req.params.pk, 10);
      const result = await assignSectionFaculty({
        sectionPk,
        body: req.body,
        req,
      });

      return res.json(result);
    } catch (err) {
      console.error('[facultyController.setSectionFaculty]', err);
      if (err.http) {
        return res.status(err.http).json({
          code: err.code,
          message: err.message,
          ...(err.data ? { data: err.data } : {}),
        });
      }
      return res.status(500).json({ code: 'SERVER_ERROR', message: 'Failed to assign faculty to section', details: err.message });
    }
  },

  /**
   * 4.6 POST /api/planning/sections/bulk-assign
   * Bulk faculty assignment across multiple sections.
   */
  async bulkAssign(req, res) {
    try {
      const { section_pks, primary, secondary, remark, mode } = req.body || {};

      if (!Array.isArray(section_pks) || section_pks.length === 0) {
        return res.status(400).json({ code: 'VALIDATION', message: 'section_pks must be a non-empty array.' });
      }

      if (section_pks.length > 200) {
        return res.status(400).json({ code: 'VALIDATION', message: 'section_pks exceeds maximum batch limit of 200.' });
      }

      const result = await bulkAssign({
        sectionPks: section_pks,
        primary,
        secondary,
        remark,
        mode: mode || 'FILL_EMPTY',
        req,
      });

      return res.json({ data: result });
    } catch (err) {
      console.error('[facultyController.bulkAssign]', err);
      if (err.http) {
        return res.status(err.http).json({ code: err.code, message: err.message });
      }
      return res.status(500).json({ code: 'SERVER_ERROR', message: 'Bulk assignment failed', details: err.message });
    }
  },

  /**
   * 4.7 POST /api/planning/faculty/feedback-bulk
   * Bulk feedback summaries for grid/review pages (avoids N+1 queries).
   */
  async feedbackBulk(req, res) {
    try {
      permissionGate.assert(req, { action: 'FEEDBACK_READ' });
      const { faculty_ids } = req.body || {};

      if (!Array.isArray(faculty_ids)) {
        return res.status(400).json({ code: 'VALIDATION', message: 'faculty_ids must be an array.' });
      }

      if (faculty_ids.length > 150) {
        return res.status(400).json({ code: 'VALIDATION', message: 'faculty_ids exceeds maximum limit of 150.' });
      }

      const cleanIds = Array.from(new Set(faculty_ids.map(Number).filter(id => !isNaN(id))));
      if (cleanIds.length === 0) {
        return res.json({ data: {} });
      }

      const faculties = await Faculty.findAll({
        where: { id: cleanIds },
        attributes: ['id', 'name'],
        raw: true,
      });

      const aliases = await PlanFacultyAlias.findAll({
        where: { faculty_id: cleanIds },
        attributes: ['faculty_id', 'alias_norm'],
        raw: true,
      });

      const facultyNormMap = new Map();
      const allNorms = new Set();

      for (const f of faculties) {
        const norm = normalizeName(f.name);
        if (norm) {
          facultyNormMap.set(f.id, [norm]);
          allNorms.add(norm);
        }
      }

      for (const a of aliases) {
        if (!facultyNormMap.has(a.faculty_id)) {
          facultyNormMap.set(a.faculty_id, []);
        }
        facultyNormMap.get(a.faculty_id).push(a.alias_norm);
        allNorms.add(a.alias_norm);
      }

      const feedbackByNorm = new Map();
      if (allNorms.size > 0) {
        const indexRows = await PlanFeedbackIndex.findAll({
          where: { faculty_norm: Array.from(allNorms) },
          raw: true,
        });
        for (const r of indexRows) {
          if (!feedbackByNorm.has(r.faculty_norm)) {
            feedbackByNorm.set(r.faculty_norm, []);
          }
          feedbackByNorm.get(r.faculty_norm).push(r);
        }
      }

      const resultMap = {};
      for (const id of cleanIds) {
        const norms = facultyNormMap.get(id) || [];
        const combinedRows = [];
        for (const n of norms) {
          combinedRows.push(...(feedbackByNorm.get(n) || []));
        }

        if (combinedRows.length === 0) {
          resultMap[String(id)] = null;
        } else {
          const s = summarize(combinedRows);
          resultMap[String(id)] = {
            band: s.band,
            overall_avg: s.overall?.avg || null,
            latest_avg: s.latest?.avg || null,
            latest_term: s.latest?.term || null,
            responses: s.overall?.responses || 0,
            terms: s.overall?.terms || 0,
            trend: s.trend,
          };
        }
      }

      return res.json({ data: resultMap });
    } catch (err) {
      console.error('[facultyController.feedbackBulk]', err);
      if (err.http) {
        return res.status(err.http).json({ code: err.code, message: err.message });
      }
      return res.status(500).json({ code: 'SERVER_ERROR', message: 'Failed to retrieve bulk feedback', details: err.message });
    }
  },

  /**
   * 4.8 GET /api/planning/faculty/unlinked
   * Discovers unlinked raw faculty names with fuzzy matching suggestions.
   */
  async getUnlinked(req, res) {
    try {
      permissionGate.assert(req, { action: 'FEEDBACK_READ' });
      const { cycle_id, q, limit = '50' } = req.query;

      if (!cycle_id) {
        return res.status(400).json({ code: 'VALIDATION', message: 'cycle_id is required.' });
      }

      const cycle = await PlanCycle.findByPk(parseInt(cycle_id, 10));
      if (!cycle) {
        return res.status(404).json({ code: 'NOT_FOUND', message: 'Cycle not found.' });
      }

      const userScope = req.planningScope;
      const isAdmin = !!userScope?.is_admin;
      const scopedDeptIds = (userScope?.departments || []).map(d => Number(d.id));

      let deptFilterSql = '';
      const replacements = { cycleId: cycle.id };
      if (!isAdmin && scopedDeptIds.length > 0) {
        deptFilterSql = ' AND o.department_id IN (:scopedDeptIds)';
        replacements.scopedDeptIds = scopedDeptIds;
      }

      const sql = `
        SELECT 
          sf.faculty_name_raw,
          COUNT(s.id)::int AS sections_count,
          ARRAY_AGG(DISTINCT s.course_code) AS course_codes
        FROM app.plan_section_faculty sf
        JOIN app.plan_section s ON s.id = sf.section_pk
        JOIN app.plan_offering o ON o.id = s.offering_id
        WHERE s.cycle_id = :cycleId
          AND s.status = 'ACTIVE'
          AND o.status = 'ACTIVE'
          AND sf.faculty_id IS NULL
          AND NOT sf.is_tbd
          AND sf.faculty_name_raw IS NOT NULL
          AND TRIM(sf.faculty_name_raw) != ''
          ${deptFilterSql}
        GROUP BY sf.faculty_name_raw
        ORDER BY sections_count DESC
        LIMIT :maxLimit
      `;

      replacements.maxLimit = parseInt(limit, 10) || 50;

      const rows = await sequelize.query(sql, {
        replacements,
        type: sequelize.QueryTypes.SELECT,
      });

      // Load faculty pool for suggestions
      const allFaculty = await Faculty.findAll({
        where: { active: 'yes' },
        attributes: ['id', 'name', 'department_id'],
        include: [{ model: Department, attributes: ['description'], required: false }],
        raw: false,
      });

      const unlinkedResults = [];
      const filterQ = q ? String(q).trim().toLowerCase() : null;

      for (const r of rows) {
        const rawName = r.faculty_name_raw;
        if (filterQ && !rawName.toLowerCase().includes(filterQ)) continue;

        const isJoint = splitJointNames(rawName).length > 1;
        const norm = normalizeName(rawName);

        const suggestions = [];
        if (!isJoint) {
          for (const f of allFaculty) {
            const score = tokenJaccard(rawName, f.name);
            if (score >= 0.5) {
              suggestions.push({
                faculty_id: f.id,
                name: f.name,
                department: f.department?.description || f.Department?.description || null,
                score: Number(score.toFixed(2)),
              });
            }
          }
          suggestions.sort((a, b) => b.score - a.score);
        }

        unlinkedResults.push({
          name_raw: rawName,
          norm,
          sections: Number(r.sections_count),
          courses: (r.course_codes || []).slice(0, 5),
          joint: isJoint,
          ...(isJoint ? { advice: 'Split into Primary and Secondary' } : {}),
          suggestions: isJoint ? [] : suggestions.slice(0, 3),
        });
      }

      return res.json({ data: unlinkedResults });
    } catch (err) {
      console.error('[facultyController.getUnlinked]', err);
      if (err.http) {
        return res.status(err.http).json({ code: err.code, message: err.message });
      }
      return res.status(500).json({ code: 'SERVER_ERROR', message: 'Failed to retrieve unlinked faculty names', details: err.message });
    }
  },

  /**
   * 4.8 POST /api/planning/faculty/aliases
   * Creates or confirms a faculty name alias.
   */
  async createAlias(req, res) {
    const transaction = await sequelize.transaction();
    try {
      const { raw, faculty_id, apply_to_cycle_id } = req.body || {};

      if (!raw || !faculty_id) {
        await transaction.rollback();
        return res.status(400).json({ code: 'VALIDATION', message: 'raw and faculty_id are required.' });
      }

      const faculty = await Faculty.findByPk(parseInt(faculty_id, 10), { transaction });
      if (!faculty) {
        await transaction.rollback();
        return res.status(404).json({ code: 'FACULTY_NOT_FOUND', message: `Faculty ID ${faculty_id} not found.` });
      }

      const aliasNorm = normalizeName(raw);
      if (!aliasNorm) {
        await transaction.rollback();
        return res.status(400).json({ code: 'VALIDATION', message: 'Normalized name is empty.' });
      }

      // Check if alias already exists pointing elsewhere
      const existing = await PlanFacultyAlias.findOne({
        where: { alias_norm: aliasNorm },
        transaction,
      });

      if (existing && existing.faculty_id !== faculty.id) {
        await transaction.rollback();
        return res.status(409).json({
          code: 'ALIAS_EXISTS',
          message: `Alias "${raw}" already points to faculty ID ${existing.faculty_id}.`,
        });
      }

      let aliasRecord = existing;
      if (!existing) {
        aliasRecord = await PlanFacultyAlias.create({
          alias_norm: aliasNorm,
          faculty_id: faculty.id,
          confirmed_by: req.user?.userId ? parseInt(req.user.userId, 10) : null,
        }, { transaction });
      }

      // Relink unlinked rows if apply_to_cycle_id given
      let relinkedCount = 0;
      if (apply_to_cycle_id) {
        const cId = parseInt(apply_to_cycle_id, 10);
        const unlinkedRows = await PlanSectionFaculty.findAll({
          include: [{
            model: PlanSection,
            where: { cycle_id: cId, status: 'ACTIVE' },
            required: true,
          }],
          where: {
            faculty_id: null,
            is_tbd: false,
          },
          transaction,
        });

        for (const row of unlinkedRows) {
          if (normalizeName(row.faculty_name_raw) === aliasNorm) {
            row.faculty_id = faculty.id;
            await row.save({ transaction });
            relinkedCount++;
          }
        }
      }

      await transaction.commit();

      return res.json({
        data: {
          alias: aliasRecord,
          relinked: relinkedCount,
        },
      });
    } catch (err) {
      await transaction.rollback();
      console.error('[facultyController.createAlias]', err);
      return res.status(500).json({ code: 'SERVER_ERROR', message: 'Failed to create alias', details: err.message });
    }
  },

  /**
   * GET /api/planning/faculty/aliases
   * Lists aliases for a faculty member.
   */
  async getAliases(req, res) {
    try {
      const { faculty_id } = req.query;
      const where = {};
      if (faculty_id) {
        where.faculty_id = parseInt(faculty_id, 10);
      }

      const aliases = await PlanFacultyAlias.findAll({
        where,
        order: [['created_at', 'DESC']],
      });

      return res.json({ data: aliases });
    } catch (err) {
      console.error('[facultyController.getAliases]', err);
      return res.status(500).json({ code: 'SERVER_ERROR', message: 'Failed to retrieve aliases', details: err.message });
    }
  },

  /**
   * DELETE /api/planning/faculty/aliases/:id
   * Admin removes an alias.
   */
  async deleteAlias(req, res) {
    try {
      const isAdmin = !!(req.planningScope?.is_admin || req.user?.role === 'admin');
      if (!isAdmin) {
        return res.status(403).json({ code: 'FORBIDDEN', message: 'Admin privileges required to delete aliases.' });
      }

      const aliasId = parseInt(req.params.id, 10);
      const deleted = await PlanFacultyAlias.destroy({ where: { id: aliasId } });

      if (!deleted) {
        return res.status(404).json({ code: 'NOT_FOUND', message: 'Alias not found.' });
      }

      return res.json({ data: { id: aliasId, deleted: true } });
    } catch (err) {
      console.error('[facultyController.deleteAlias]', err);
      return res.status(500).json({ code: 'SERVER_ERROR', message: 'Failed to delete alias', details: err.message });
    }
  },

  /**
   * POST /api/planning/faculty/feedback-index/refresh (admin only)
   * Enqueues background FEEDBACK_INDEX_REFRESH job.
   */
  async refreshFeedbackIndex(req, res) {
    try {
      const isAdmin = !!(req.planningScope?.is_admin || req.user?.role === 'admin');
      if (!isAdmin) {
        return res.status(403).json({ code: 'FORBIDDEN', message: 'Administrator privileges required.' });
      }

      const job = await addPlanningJob('FEEDBACK_INDEX_REFRESH', {});
      return res.status(202).json({
        data: {
          jobId: job.id,
          message: 'Feedback index refresh job enqueued successfully.',
        },
      });
    } catch (err) {
      console.error('[facultyController.refreshFeedbackIndex]', err);
      return res.status(500).json({ code: 'SERVER_ERROR', message: 'Failed to enqueue feedback index refresh', details: err.message });
    }
  },
};

module.exports = facultyController;
