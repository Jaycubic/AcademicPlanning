// server/service/planning/guide/readinessRules.js
'use strict';

const STEP_KEYS = [
  'LEDGER',
  'SETUP',
  'PREFLIGHT',
  'DEMAND',
  'COPY_FORWARD',
  'SECTIONING',
  'DATA_QUALITY',
  'OPEN_FACULTY_ENTRY',
  'FACULTY_ENTRY',
  'REVIEW',
  'LOCK',
  'EXPORT',
];

const STEP_TITLES = {
  LEDGER: 'Course allocation is up to date',
  SETUP: 'Review planning settings',
  PREFLIGHT: 'Check data',
  DEMAND: 'Calculate demand',
  COPY_FORWARD: "Copy last year's fixed classes",
  SECTIONING: 'Create sections',
  DATA_QUALITY: 'Fix data issues',
  OPEN_FACULTY_ENTRY: 'Open for HODs',
  FACULTY_ENTRY: 'HODs assign faculty',
  REVIEW: 'Deans review',
  LOCK: 'Lock the plan',
  EXPORT: 'Export to Excel',
};

const STEP_OWNERS = {
  LEDGER: 'ADMIN',
  SETUP: 'ADMIN',
  PREFLIGHT: 'ADMIN',
  DEMAND: 'ADMIN',
  COPY_FORWARD: 'ADMIN',
  SECTIONING: 'ADMIN',
  DATA_QUALITY: 'ADMIN',
  OPEN_FACULTY_ENTRY: 'ADMIN',
  FACULTY_ENTRY: 'HOD',
  REVIEW: 'DEAN',
  LOCK: 'ADMIN',
  EXPORT: 'ANY',
};

const CYCLE_STATUS_ORDER = {
  DRAFT: 1,
  DEMAND_READY: 2,
  SECTIONED: 3,
  FACULTY_ENTRY: 4,
  UNDER_REVIEW: 5,
  LOCKED: 6,
};

/**
 * Pure evaluation of planning readiness and step states.
 *
 * @param {object} input
 * @param {object} input.cycle
 * @param {object} input.ledger - { total_rows, null_source_type, with_source_type_pct }
 * @param {object} input.offerings - { demand_count, total_count, missing_sections_count, needs_resection_count, owner_unresolved_count }
 * @param {object} input.submissions - { total, submitted, approved, open, awaiting }
 * @param {boolean} input.hasExport
 * @param {object} input.scope - { is_admin, roles, departments, schools }
 * @returns {object} { steps: [...], next_step_key: string|null }
 */
function evaluateReadiness({
  cycle = {},
  ledger = {},
  offerings = {},
  submissions = {},
  hasExport = false,
  scope = { is_admin: true, roles: ['ADMIN'] },
}) {
  const isBaseline = Boolean(cycle.is_baseline);
  const status = cycle.status || 'DRAFT';
  const statusIdx = CYCLE_STATUS_ORDER[status] || 1;
  const config = cycle.config || {};
  const runs = config.runs || {};
  const startConfig = config.start || {};

  // If cycle is baseline, all steps are LOCKED_OUT except EXPORT, next_step_key is null
  if (isBaseline) {
    const steps = STEP_KEYS.map((key) => {
      const owner = STEP_OWNERS[key];
      const title = STEP_TITLES[key];
      if (key === 'EXPORT') {
        return {
          key,
          title,
          owner,
          state: hasExport ? 'DONE' : 'READY',
          metrics: {},
          blockers: [],
          stale: false,
          cta: {
            type: 'ROUTE',
            label: 'Open Reports & Export',
            route: '/planning/reports',
          },
          last_run_at: null,
        };
      }
      return {
        key,
        title,
        owner,
        state: 'LOCKED_OUT',
        metrics: {},
        blockers: [],
        stale: false,
        last_run_at: null,
      };
    });

    return { steps, next_step_key: null };
  }

  const steps = [];

  // 1. LEDGER
  const ledgerRows = Number(ledger.total_rows || 0);
  const nullSourceType = Number(ledger.null_source_type || 0);
  let ledgerState = 'READY';
  const ledgerBlockers = [];

  if (ledgerRows === 0) {
    ledgerState = 'BLOCKED';
    ledgerBlockers.push({
      code: 'NO_LEDGER',
      message: 'No course allocation data found. Run Course Allocation first.',
    });
  } else if (nullSourceType > 0) {
    ledgerState = 'NEEDS_ATTENTION';
    ledgerBlockers.push({
      code: 'LEDGER_NO_SOURCE_TYPE',
      message: `${nullSourceType} rows have NULL source_type. Re-run Course Allocation.`,
    });
  } else {
    ledgerState = 'DONE';
  }

  steps.push({
    key: 'LEDGER',
    title: STEP_TITLES.LEDGER,
    owner: STEP_OWNERS.LEDGER,
    state: ledgerState,
    metrics: {
      rows: ledgerRows,
      with_source_type_pct: ledger.with_source_type_pct ?? (ledgerRows > 0 && nullSourceType === 0 ? 100 : 0),
    },
    blockers: ledgerBlockers,
    stale: false,
    cta: {
      type: 'ROUTE',
      label: 'Open Course Allocation',
      route: '/annexureStudent',
    },
    last_run_at: null,
  });

  // 2. SETUP
  const hasSettingsReviewed = Boolean(config.settings_reviewed);
  steps.push({
    key: 'SETUP',
    title: STEP_TITLES.SETUP,
    owner: STEP_OWNERS.SETUP,
    state: hasSettingsReviewed ? 'DONE' : 'OPTIONAL',
    metrics: {
      default_capacity: cycle.default_capacity || 40,
      workload: cycle.workload_credits_per_faculty || 12,
      strategy: cycle.sectioning_strategy || 'FILL_THEN_REBALANCE',
    },
    blockers: [],
    stale: false,
    cta: {
      type: 'ROUTE',
      label: 'Review Settings',
      route: '/planning/console?tab=settings',
    },
    last_run_at: null,
  });

  // 3. PREFLIGHT
  const preflightRun = runs.preflight;
  let preflightState = 'READY';
  const preflightBlockers = [];

  if (ledgerState === 'BLOCKED') {
    preflightState = 'BLOCKED';
  } else if (preflightRun) {
    if (preflightRun.ok) {
      preflightState = 'DONE';
    } else {
      preflightState = 'NEEDS_ATTENTION';
      if (Array.isArray(preflightRun.blockers)) {
        preflightBlockers.push(...preflightRun.blockers);
      }
    }
  }

  steps.push({
    key: 'PREFLIGHT',
    title: STEP_TITLES.PREFLIGHT,
    owner: STEP_OWNERS.PREFLIGHT,
    state: preflightState,
    metrics: {
      ok: Boolean(preflightRun?.ok),
      blockers_count: preflightRun?.blockers?.length || 0,
    },
    blockers: preflightBlockers,
    stale: false,
    cta: {
      type: 'ACTION',
      label: 'Run Preflight Check',
      action: 'RUN_PREFLIGHT',
    },
    last_run_at: preflightRun?.at || null,
  });

  // 4. DEMAND
  const demandRun = runs.demand;
  const demandOfferingsCount = Number(offerings.demand_count || 0);
  let demandState = 'READY';
  let demandStale = false;
  let demandStaleReason = null;

  if (ledgerState === 'BLOCKED' || preflightState === 'BLOCKED') {
    demandState = 'BLOCKED';
  } else if (demandRun && demandOfferingsCount > 0) {
    demandState = 'DONE';
    // Stale check: current ledger rows vs demand run's ledger rows
    if (demandRun.ledger_rows !== undefined && demandRun.ledger_rows !== ledgerRows) {
      demandStale = true;
      demandStaleReason = 'Course allocation changed after demand was calculated — recalculate.';
    }
  }

  steps.push({
    key: 'DEMAND',
    title: STEP_TITLES.DEMAND,
    owner: STEP_OWNERS.DEMAND,
    state: demandState,
    metrics: {
      demand_offerings: demandOfferingsCount,
      inserted: demandRun?.inserted || 0,
      updated: demandRun?.updated || 0,
    },
    blockers: [],
    stale: demandStale,
    stale_reason: demandStaleReason,
    cta: {
      type: 'ACTION',
      label: demandStale ? 'Recalculate demand' : 'Calculate demand',
      action: 'RUN_DEMAND',
    },
    last_run_at: demandRun?.at || null,
  });

  // 5. COPY_FORWARD
  const copyForwardRun = runs.copy_forward;
  const copyForwardSource = startConfig.copy_forward?.source;
  const noPriorCycle = !cycle.prior_cycle_id;
  let copyForwardState = 'READY';

  if (copyForwardRun) {
    copyForwardState = 'DONE';
  } else if (copyForwardSource === 'NONE' || (noPriorCycle && copyForwardSource !== 'FOUNDATION_CORE_PLANNING')) {
    copyForwardState = 'OPTIONAL';
  } else if (demandState !== 'DONE') {
    copyForwardState = 'READY';
  }

  steps.push({
    key: 'COPY_FORWARD',
    title: STEP_TITLES.COPY_FORWARD,
    owner: STEP_OWNERS.COPY_FORWARD,
    state: copyForwardState,
    metrics: {
      offerings_copied: copyForwardRun?.offerings_copied || 0,
      sections_copied: copyForwardRun?.sections_copied || 0,
    },
    blockers: [],
    stale: false,
    cta: {
      type: 'ACTION',
      label: "Copy last year's plan",
      action: 'RUN_COPY_FORWARD',
    },
    last_run_at: copyForwardRun?.at || null,
  });

  // 6. SECTIONING
  const sectioningRun = runs.sectioning;
  const missingSections = Number(offerings.missing_sections_count || 0);
  const needsResection = Number(offerings.needs_resection_count || 0);
  let sectioningState = 'READY';

  if (demandState !== 'DONE') {
    sectioningState = 'BLOCKED';
  } else if (statusIdx >= CYCLE_STATUS_ORDER.SECTIONED && missingSections === 0 && needsResection === 0) {
    sectioningState = 'DONE';
  } else if (missingSections > 0 || needsResection > 0) {
    sectioningState = 'NEEDS_ATTENTION';
  }

  steps.push({
    key: 'SECTIONING',
    title: STEP_TITLES.SECTIONING,
    owner: STEP_OWNERS.SECTIONING,
    state: sectioningState,
    metrics: {
      offerings_without_sections: missingSections,
      needs_resection: needsResection,
    },
    blockers: [],
    stale: false,
    cta: {
      type: 'ACTION',
      label: 'Create sections',
      action: 'RUN_SECTIONING',
    },
    last_run_at: sectioningRun?.at || null,
  });

  // 7. DATA_QUALITY
  const ownerUnresolved = Number(offerings.owner_unresolved_count || 0);
  const validateRun = runs.validate;
  const criticalRules = ['V001', 'V002', 'V004', 'V010', 'V011', 'V012'];
  const hasCriticalErrors = Boolean(
    validateRun?.error_rules && validateRun.error_rules.some((r) => criticalRules.includes(r))
  );
  // Stale check if validate run is older than sectioning run
  const validateStale = Boolean(
    sectioningRun?.at && validateRun?.at && new Date(validateRun.at) < new Date(sectioningRun.at)
  );

  let dataQualityState = 'READY';
  if (sectioningState !== 'DONE' && sectioningState !== 'NEEDS_ATTENTION') {
    dataQualityState = 'BLOCKED';
  } else if (ownerUnresolved === 0 && validateRun && !hasCriticalErrors && !validateStale) {
    dataQualityState = 'DONE';
  } else {
    dataQualityState = 'NEEDS_ATTENTION';
  }

  steps.push({
    key: 'DATA_QUALITY',
    title: STEP_TITLES.DATA_QUALITY,
    owner: STEP_OWNERS.DATA_QUALITY,
    state: dataQualityState,
    metrics: {
      owner_unresolved: ownerUnresolved,
      critical_errors: hasCriticalErrors,
      error_rules: validateRun?.error_rules || [],
    },
    blockers: [],
    stale: validateStale,
    cta: {
      type: 'ROUTE',
      label: 'Fix data issues',
      route: ownerUnresolved > 0 ? '/planning/console?tab=ownership' : '/planning/console?tab=pipeline',
    },
    last_run_at: validateRun?.at || null,
  });

  // 8. OPEN_FACULTY_ENTRY
  let openFacultyState = 'READY';
  const adminStepsDoneOrOptional = [
    ledgerState,
    setupDoneOrOptional(hasSettingsReviewed),
    preflightState,
    demandState,
    copyForwardState,
    sectioningState,
    dataQualityState,
  ].every((s) => s === 'DONE' || s === 'OPTIONAL');

  if (statusIdx >= CYCLE_STATUS_ORDER.FACULTY_ENTRY) {
    openFacultyState = 'DONE';
  } else if (!adminStepsDoneOrOptional) {
    openFacultyState = 'BLOCKED';
  }

  steps.push({
    key: 'OPEN_FACULTY_ENTRY',
    title: STEP_TITLES.OPEN_FACULTY_ENTRY,
    owner: STEP_OWNERS.OPEN_FACULTY_ENTRY,
    state: openFacultyState,
    metrics: {},
    blockers: [],
    stale: false,
    cta: {
      type: 'ACTION',
      label: 'Open for HODs',
      action: 'ADVANCE_CYCLE',
    },
    last_run_at: null,
  });

  // 9. FACULTY_ENTRY
  const subsTotal = Number(submissions.total || 0);
  const subsSubmitted = Number(submissions.submitted || 0);
  const subsApproved = Number(submissions.approved || 0);
  const completedSubs = subsSubmitted + subsApproved;
  let facultyEntryState = 'READY';

  if (statusIdx < CYCLE_STATUS_ORDER.FACULTY_ENTRY) {
    facultyEntryState = 'BLOCKED';
  } else if (subsTotal > 0 && completedSubs === subsTotal) {
    facultyEntryState = 'DONE';
  } else if (completedSubs > 0) {
    facultyEntryState = 'IN_PROGRESS';
  }

  const pctFaculty = subsTotal > 0 ? Math.round((completedSubs / subsTotal) * 100) : 0;

  steps.push({
    key: 'FACULTY_ENTRY',
    title: STEP_TITLES.FACULTY_ENTRY,
    owner: STEP_OWNERS.FACULTY_ENTRY,
    state: facultyEntryState,
    metrics: {
      submitted: completedSubs,
      total: subsTotal,
      pct: pctFaculty,
    },
    blockers: [],
    stale: false,
    cta: {
      type: 'ROUTE',
      label: 'Assign faculty',
      route: '/planning/workspace',
    },
    last_run_at: null,
  });

  // 10. REVIEW
  let reviewState = 'READY';
  if (statusIdx < CYCLE_STATUS_ORDER.FACULTY_ENTRY) {
    reviewState = 'BLOCKED';
  } else if (subsTotal > 0 && subsApproved === subsTotal) {
    reviewState = 'DONE';
  } else if (subsApproved > 0) {
    reviewState = 'IN_PROGRESS';
  }

  steps.push({
    key: 'REVIEW',
    title: STEP_TITLES.REVIEW,
    owner: STEP_OWNERS.REVIEW,
    state: reviewState,
    metrics: {
      approved: subsApproved,
      total: subsTotal,
      awaiting: subsTotal - subsApproved,
    },
    blockers: [],
    stale: false,
    cta: {
      type: 'ROUTE',
      label: 'Review submissions',
      route: '/planning/review',
    },
    last_run_at: null,
  });

  // 11. LOCK
  let lockState = 'READY';
  if (status === 'LOCKED') {
    lockState = 'DONE';
  } else if (reviewState !== 'DONE') {
    lockState = 'BLOCKED';
  }

  steps.push({
    key: 'LOCK',
    title: STEP_TITLES.LOCK,
    owner: STEP_OWNERS.LOCK,
    state: lockState,
    metrics: {},
    blockers: [],
    stale: false,
    cta: {
      type: 'ACTION',
      label: 'Lock planning year',
      action: 'LOCK_CYCLE',
    },
    last_run_at: null,
  });

  // 12. EXPORT
  steps.push({
    key: 'EXPORT',
    title: STEP_TITLES.EXPORT,
    owner: STEP_OWNERS.EXPORT,
    state: hasExport ? 'DONE' : 'READY',
    metrics: {},
    blockers: [],
    stale: false,
    cta: {
      type: 'ROUTE',
      label: 'Export to Excel',
      route: '/planning/reports',
    },
    last_run_at: null,
  });

  // Compute next_step_key
  // First step in catalogue order whose state is NOT DONE and NOT OPTIONAL
  let nextStepKey = null;
  for (const step of steps) {
    if (step.state !== 'DONE' && step.state !== 'OPTIONAL') {
      nextStepKey = step.key;
      break;
    }
  }

  // Filter CTAs based on caller scope
  // For non-admin, strip CTAs on steps they cannot act upon
  const isAdmin = Boolean(scope.is_admin);
  const isDean = Boolean(scope.roles && scope.roles.includes('DEAN'));
  const isHod = Boolean(scope.roles && scope.roles.includes('HOD'));

  for (const step of steps) {
    const owner = step.owner;
    let allowed = false;
    if (isAdmin) {
      allowed = true;
    } else if (owner === 'HOD' && isHod) {
      allowed = true;
    } else if (owner === 'DEAN' && isDean) {
      allowed = true;
    } else if (owner === 'ANY') {
      allowed = true;
    }

    if (!allowed) {
      delete step.cta;
    }
  }

  return {
    steps,
    next_step_key: nextStepKey,
  };
}

function setupDoneOrOptional(reviewed) {
  return reviewed ? 'DONE' : 'OPTIONAL';
}

module.exports = {
  STEP_KEYS,
  STEP_TITLES,
  STEP_OWNERS,
  evaluateReadiness,
};
