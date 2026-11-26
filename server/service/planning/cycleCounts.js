'use strict';
// Summary counts for the planning-cycle list: 3 grouped queries for all cycles instead of 3 queries per cycle.
const { fn, col } = require('sequelize');

const SUBMITTED = new Set(['SUBMITTED', 'APPROVED']);

/** Pure: grouped rows -> Map(cycleId -> counts), identical to the old per-cycle count()/findAll(). */
function combineCycleCounts(cycleIds, offeringRows, sectionRows, submissionRows) {
  const out = new Map(cycleIds.map((id) => [String(id), { offerings: 0, sections: 0, departments_total: 0, departments_submitted: 0 }]));
  const at = (id) => out.get(String(id));
  for (const r of offeringRows) { const c = at(r.cycle_id); if (c) c.offerings += Number(r.n); }
  for (const r of sectionRows) { const c = at(r.cycle_id); if (c) c.sections += Number(r.n); }
  for (const r of submissionRows) {
    const c = at(r.cycle_id);
    if (!c) continue;
    c.departments_total += Number(r.n);
    if (SUBMITTED.has(r.status)) c.departments_submitted += Number(r.n);
  }
  return { get: (id) => out.get(String(id)) };
}

async function loadCycleCounts(cycleIds, { PlanOffering, PlanSection, PlanSubmission }) {
  if (!cycleIds.length) return combineCycleCounts([], [], [], []);
  const where = { cycle_id: cycleIds };
  const n = [fn('COUNT', col('*')), 'n'];
  const [offerings, sections, submissions] = await Promise.all([
    PlanOffering.findAll({ attributes: ['cycle_id', n], where, group: ['cycle_id'], raw: true }),
    PlanSection.findAll({ attributes: ['cycle_id', n], where, group: ['cycle_id'], raw: true }),
    PlanSubmission.findAll({ attributes: ['cycle_id', 'status', n], where, group: ['cycle_id', 'status'], raw: true }),
  ]);
  return combineCycleCounts(cycleIds, offerings, sections, submissions);
}

module.exports = { combineCycleCounts, loadCycleCounts };
