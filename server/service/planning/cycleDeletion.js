'use strict';
// Why a planning cycle ("plan") cannot be deleted right now. Deleting cascades to its allocation, offerings, sections
// and stage state, so it is limited to an unreferenced DRAFT; everything that points at it is reported up front.

function cycleDeleteBlockers(cycle, { dependentCycleIds = [], portalLinks = 0 } = {}) {
  const blockers = [];
  if (cycle.status !== 'DRAFT') {
    blockers.push({ code: 'INVALID_STATUS', message: `Only DRAFT plans can be deleted; this one is ${cycle.status}.` });
  }
  if (cycle.is_baseline) {
    blockers.push({ code: 'BASELINE_CYCLE', message: 'The baseline plan cannot be deleted.' });
  }
  if (dependentCycleIds.length > 0) {
    blockers.push({
      code: 'USED_AS_PRIOR_CYCLE',
      message: `Plan(s) ${dependentCycleIds.join(', ')} use this plan as their prior cycle. Delete or relink them first.`,
    });
  }
  if (portalLinks > 0) {
    blockers.push({ code: 'ELECTIVE_PORTAL_LINKED', message: 'The elective portal is linked to this plan. Unlink it there first.' });
  }
  return blockers;
}

module.exports = { cycleDeleteBlockers };
