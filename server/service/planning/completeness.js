// server/service/planning/completeness.js
'use strict';

const sequelize = require('../../config/connection');

/**
 * Computes live completeness metrics for departments in a planning cycle.
 *
 * @param {number} cycleId - PlanCycle ID
 * @param {number|number[]} [departmentIds] - Optional single dept ID or array of dept IDs
 * @returns {Promise<object|Map<number, object>>}
 */
async function computeCompleteness(cycleId, departmentIds) {
  const isSingle = typeof departmentIds === 'number' && !isNaN(departmentIds);
  let deptArray = null;

  if (isSingle) {
    deptArray = [departmentIds];
  } else if (Array.isArray(departmentIds)) {
    deptArray = departmentIds.map(d => Number(d)).filter(d => !isNaN(d));
  }

  let filterSql = '';
  const replacements = { cycleId: parseInt(cycleId, 10) };

  if (deptArray && deptArray.length > 0) {
    filterSql = ' AND o.department_id = ANY(:deptArray)';
    replacements.deptArray = deptArray;
  }

  const sql = `
    SELECT 
      o.department_id,
      COUNT(sec.id)::int AS sections,
      COUNT(CASE WHEN p.id IS NOT NULL AND NOT p.is_tbd AND (p.faculty_id IS NOT NULL OR (p.faculty_name_raw IS NOT NULL AND TRIM(p.faculty_name_raw) != '')) THEN 1 END)::int AS with_pf,
      COUNT(CASE WHEN p.id IS NOT NULL AND p.is_tbd THEN 1 END)::int AS tbd_pf,
      COUNT(CASE WHEN p.id IS NULL THEN 1 END)::int AS missing_pf,
      COUNT(CASE WHEN p.id IS NOT NULL AND ((COALESCE(p.credits, 0) + COALESCE(s.credits, 0)) != o.credits) THEN 1 END)::int AS credit_mismatch,
      COUNT(CASE WHEN sec.remark IS NOT NULL AND TRIM(sec.remark) != '' THEN 1 END)::int AS with_remark
    FROM app.plan_section sec
    JOIN app.plan_offering o ON o.id = sec.offering_id
    LEFT JOIN app.plan_section_faculty p ON p.section_pk = sec.id AND p.role = 'PRIMARY'
    LEFT JOIN app.plan_section_faculty s ON s.section_pk = sec.id AND s.role = 'SECONDARY'
    WHERE sec.cycle_id = :cycleId
      AND sec.status = 'ACTIVE'
      AND o.status = 'ACTIVE'
      AND o.department_id IS NOT NULL
      ${filterSql}
    GROUP BY o.department_id
  `;

  const rows = await sequelize.query(sql, {
    replacements,
    type: sequelize.QueryTypes.SELECT,
  });

  const resultMap = new Map();

  for (const r of rows) {
    const deptId = Number(r.department_id);
    const sections = Number(r.sections) || 0;
    const with_pf = Number(r.with_pf) || 0;
    const tbd_pf = Number(r.tbd_pf) || 0;
    const missing_pf = Number(r.missing_pf) || 0;
    const credit_mismatch = Number(r.credit_mismatch) || 0;
    const with_remark = Number(r.with_remark) || 0;
    const pct = sections > 0 ? Math.round((100 * with_pf) / sections) : 0;

    resultMap.set(deptId, {
      sections,
      with_pf,
      tbd_pf,
      missing_pf,
      credit_mismatch,
      with_remark,
      pct,
    });
  }

  // If specific departmentIds were requested, ensure all have entries (even if 0 sections)
  if (deptArray && deptArray.length > 0) {
    for (const dId of deptArray) {
      if (!resultMap.has(dId)) {
        resultMap.set(dId, {
          sections: 0,
          with_pf: 0,
          tbd_pf: 0,
          missing_pf: 0,
          credit_mismatch: 0,
          with_remark: 0,
          pct: 0,
        });
      }
    }
  }

  if (isSingle) {
    return resultMap.get(departmentIds) || {
      sections: 0,
      with_pf: 0,
      tbd_pf: 0,
      missing_pf: 0,
      credit_mismatch: 0,
      with_remark: 0,
      pct: 0,
    };
  }

  return resultMap;
}

/**
 * Pure calculation of completeness metrics from in-memory section list.
 * @param {Array<object>} sectionList
 * @returns {object}
 */
function calculateCompleteness(sectionList = []) {
  let sections = 0;
  let with_pf = 0;
  let tbd_pf = 0;
  let missing_pf = 0;
  let credit_mismatch = 0;
  let with_remark = 0;

  for (const s of sectionList) {
    sections++;
    const p = s.primary || s.pf;
    const sec = s.secondary || s.sf;
    const offeringCredits = Number(s.credits !== undefined ? s.credits : (s.offering_credits || 0));

    if (s.remark && String(s.remark).trim()) {
      with_remark++;
    }

    if (!p) {
      missing_pf++;
    } else if (p.is_tbd) {
      tbd_pf++;
    } else if (p.faculty_id !== null || (p.faculty_name_raw && String(p.faculty_name_raw).trim())) {
      with_pf++;
      const totalCredits = Number(p.credits || 0) + Number(sec?.credits || 0);
      if (totalCredits !== offeringCredits) {
        credit_mismatch++;
      }
    } else {
      missing_pf++;
    }
  }

  const pct = sections > 0 ? Math.round((100 * with_pf) / sections) : 0;
  return {
    sections,
    with_pf,
    tbd_pf,
    missing_pf,
    credit_mismatch,
    with_remark,
    pct,
  };
}

module.exports = {
  computeCompleteness,
  calculateCompleteness,
};
