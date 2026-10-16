// server/service/planning/guide/startContext.js
'use strict';

const { QueryTypes } = require('sequelize');
const sequelize = require('../../../config/connection');
const { PlanCycle } = require('../../../models/planning');

/**
 * Returns planning start context for the wizard and Planning Home.
 *
 * @param {object} options
 * @param {object} options.user
 * @param {object} options.scope
 * @returns {Promise<object>} start context data
 */
async function getStartContext({ user, scope = {}, workflowVersion } = {}) {
  const isAdmin = Boolean(scope.is_admin || user?.role === 'admin');

  // 1. Fetch all cycles
  const cycles = await PlanCycle.findAll({
    attributes: ['id', 'academic_year', 'annexure_academic_year', 'status', 'is_baseline', 'created_at'],
    order: [['id', 'DESC']],
    raw: true,
  });

  const cycleSummaryList = cycles.map((c) => ({
    id: c.id,
    academic_year: c.academic_year,
    status: c.status,
    is_baseline: Boolean(c.is_baseline),
  }));

  // 2. Fetch ledger stats grouped by academic_year (supports legacy annexurestudentcourses and v2 plan_allocation)
  let ledgerYearStats = [];
  try {
    const ledgerStatsSql = workflowVersion === 2
      ? `SELECT
           c.academic_year,
           COUNT(*) AS rows,
           COUNT(DISTINCT a.student_id) AS students,
           COUNT(*) FILTER (WHERE a.source_type IS NOT NULL) AS with_source_type,
           COUNT(*) FILTER (WHERE a.source_type IS NULL) AS null_source_type
         FROM app.plan_allocation a
         JOIN app.plan_cycle c ON c.id = a.cycle_id
         WHERE c.academic_year IS NOT NULL AND TRIM(c.academic_year) != ''
           AND c.workflow_version = 2
         GROUP BY c.academic_year
         ORDER BY c.academic_year DESC`
      : `SELECT
         academic_year,
         SUM(rows)::bigint AS rows,
         MAX(students)::bigint AS students,
         SUM(with_source_type)::bigint AS with_source_type,
         SUM(null_source_type)::bigint AS null_source_type
       FROM (
         SELECT 
           academic_year,
           COUNT(*) AS rows,
           COUNT(DISTINCT student_id) AS students,
           COUNT(*) FILTER (WHERE source_type IS NOT NULL) AS with_source_type,
           COUNT(*) FILTER (WHERE source_type IS NULL) AS null_source_type
         FROM app.annexurestudentcourses
         WHERE academic_year IS NOT NULL AND TRIM(academic_year) != ''
         GROUP BY academic_year
         UNION ALL
         SELECT 
           c.academic_year,
           COUNT(*) AS rows,
           COUNT(DISTINCT a.student_id) AS students,
           COUNT(*) FILTER (WHERE a.source_type IS NOT NULL) AS with_source_type,
           COUNT(*) FILTER (WHERE a.source_type IS NULL) AS null_source_type
         FROM app.plan_allocation a
         JOIN app.plan_cycle c ON c.id = a.cycle_id
         WHERE c.academic_year IS NOT NULL AND TRIM(c.academic_year) != ''
         GROUP BY c.academic_year
       ) combined
       GROUP BY academic_year
       ORDER BY academic_year DESC`;
    ledgerYearStats = await sequelize.query(ledgerStatsSql, { type: QueryTypes.SELECT });
  } catch (err) {
    console.error('[startContext] Failed to query ledger stats:', err.message);
  }

  // 3. Batches per academic year (admin only)
  const batchMap = new Map();
  if (isAdmin && ledgerYearStats.length > 0) {
    try {
      const batchSql = workflowVersion === 2
        ? `SELECT c.academic_year, ARRAY_AGG(DISTINCT a.batch ORDER BY a.batch) AS batches
           FROM app.plan_allocation a
           JOIN app.plan_cycle c ON c.id = a.cycle_id
           WHERE c.academic_year IS NOT NULL AND a.batch IS NOT NULL
             AND c.workflow_version = 2
           GROUP BY c.academic_year`
        : `SELECT academic_year, ARRAY_AGG(DISTINCT batch ORDER BY batch) AS batches
           FROM (
           SELECT academic_year, batch
           FROM app.annexurestudentcourses
           WHERE academic_year IS NOT NULL AND batch IS NOT NULL
           UNION
           SELECT c.academic_year, a.batch
           FROM app.plan_allocation a
           JOIN app.plan_cycle c ON c.id = a.cycle_id
           WHERE c.academic_year IS NOT NULL AND a.batch IS NOT NULL
         ) b
         GROUP BY academic_year`;
      const batchRows = await sequelize.query(batchSql, { type: QueryTypes.SELECT });
      for (const row of batchRows) {
        batchMap.set(String(row.academic_year).trim(), row.batches || []);
      }
    } catch (err) {
      console.error('[startContext] Failed to query batches:', err.message);
    }
  }

  // 4. Criteria enabled lookup
  const criteriaMap = new Map();
  try {
    const criteriaRows = await sequelize.query(
      `SELECT academic_year, enabled FROM app.criteria`,
      { type: QueryTypes.SELECT }
    );
    for (const row of criteriaRows) {
      criteriaMap.set(String(row.academic_year).trim(), Boolean(row.enabled));
    }
  } catch (err) {
    console.warn('[startContext] Criteria query note:', err.message);
  }

  // 5. Construct ledger_years array
  const ledgerYears = ledgerYearStats.map((item) => {
    const ay = String(item.academic_year).trim();
    const rows = parseInt(item.rows || '0', 10);
    const students = parseInt(item.students || '0', 10);
    const withSourceType = parseInt(item.with_source_type || '0', 10);
    const nullSourceType = parseInt(item.null_source_type || '0', 10);
    const withPct = rows > 0 ? Math.round((withSourceType / rows) * 100) : 0;

    // Match cycle where annexure_academic_year or academic_year matches
    const matchedCycle = cycles.find((c) => {
      const cAnnexure = String(c.annexure_academic_year || '').trim();
      const cAy = String(c.academic_year || '').trim().replace(/^AY\s*/i, '');
      return cAnnexure === ay || cAy === ay;
    });

    const entry = {
      academic_year: ay,
      rows,
      students,
      with_source_type_pct: withPct,
      has_cycle: Boolean(matchedCycle),
      cycle_id: matchedCycle ? matchedCycle.id : null,
      criteria_enabled: criteriaMap.has(ay) ? criteriaMap.get(ay) : true,
    };

    if (isAdmin) {
      entry.batches = batchMap.get(ay) || [];
    }

    return entry;
  });

  // 6. Blockers
  const blockers = [];
  if (ledgerYears.length === 0) {
    blockers.push({
      code: 'NO_LEDGER',
      message: 'No course allocation data found. Run Course Allocation first.',
      route: '/annexureStudent',
    });
  } else {
    // Check newest year
    const newest = ledgerYears[0];
    if (newest.with_source_type_pct < 100) {
      blockers.push({
        code: 'LEDGER_NO_SOURCE_TYPE',
        message: 'Re-run Course Allocation once (needed to tell Major from Minor).',
        route: '/annexureStudent',
      });
    }
  }

  // 7. Suggested configuration (admin only)
  let suggested = null;
  if (isAdmin && ledgerYears.length > 0) {
    // Find newest ledger year without a cycle
    const candidateYear = ledgerYears.find((ly) => !ly.has_cycle);
    if (candidateYear) {
      const rawAy = candidateYear.academic_year;
      const formattedAy = /^\d{4}-\d{2}$/.test(rawAy) ? `AY ${rawAy}` : rawAy;

      // Find prior cycle:
      // 1) latest non-baseline LOCKED or UNDER_REVIEW cycle
      // 2) latest baseline cycle
      // 3) null
      let priorCycle = cycles.find(
        (c) => !c.is_baseline && (c.status === 'LOCKED' || c.status === 'UNDER_REVIEW')
      );
      let priorReason = null;
      if (priorCycle) {
        priorReason = priorCycle.status === 'LOCKED'
          ? `Latest locked plan (${priorCycle.academic_year})`
          : `Latest plan under review (${priorCycle.academic_year})`;
      } else {
        priorCycle = cycles.find((c) => c.is_baseline);
        if (priorCycle) {
          priorReason = `Baseline plan (${priorCycle.academic_year})`;
        }
      }

      suggested = {
        academic_year: formattedAy,
        annexure_academic_year: rawAy,
        prior_cycle_id: priorCycle ? priorCycle.id : null,
        prior_reason: priorReason,
        default_capacity: 40,
      };
    }
  }

  return {
    ledger_years: ledgerYears,
    cycles: cycleSummaryList,
    suggested,
    blockers,
    my: {
      is_admin: isAdmin,
    },
  };
}

module.exports = {
  getStartContext,
};
