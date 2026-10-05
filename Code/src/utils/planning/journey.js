// src/utils/planning/journey.js
'use strict';

export const JOURNEY_STEPS = {
  LEDGER: {
    key: 'LEDGER',
    title: 'Course allocation is up to date',
    description: 'Students must be allocated to their courses first.',
    why: 'The plan counts how many students need each course; without allocation there is nothing to count.',
    group: 'PREPARE',
  },
  SETUP: {
    key: 'SETUP',
    title: 'Review planning settings',
    description: 'Check class size (40), tail rule and workload (12 credits).',
    why: 'These settings decide how many sections are created.',
    group: 'PREPARE',
  },
  PREFLIGHT: {
    key: 'PREFLIGHT',
    title: 'Check data',
    description: 'Make sure Major/Minor and Annexure data are complete.',
    why: 'Catches students without a Major and missing rules before they cause wrong numbers.',
    group: 'GENERATE',
  },
  DEMAND: {
    key: 'DEMAND',
    title: 'Calculate demand',
    description: 'Count students per course, per batch and semester.',
    why: 'This is the number of seats each course must provide.',
    group: 'GENERATE',
  },
  COPY_FORWARD: {
    key: 'COPY_FORWARD',
    title: "Copy last year's fixed classes",
    description: 'Bring over first-year, postgraduate and Foundation Core classes.',
    why: 'These classes do not depend on Major/Minor choices, so they are reused.',
    group: 'GENERATE',
  },
  SECTIONING: {
    key: 'SECTIONING',
    title: 'Create sections',
    description: 'Split each course into sections (A, B, C…) of the class size.',
    why: 'Example: 300 students at 40 per section → 6 sections of 40 and 2 of 30.',
    group: 'GENERATE',
  },
  DATA_QUALITY: {
    key: 'DATA_QUALITY',
    title: 'Fix data issues',
    description: 'Every course needs a department; every course needs a section.',
    why: 'Deans and HODs only see courses that belong to their department.',
    group: 'GENERATE',
  },
  OPEN_FACULTY_ENTRY: {
    key: 'OPEN_FACULTY_ENTRY',
    title: 'Open for HODs',
    description: 'Release the plan to HODs to fill in faculty.',
    why: 'Faculty entry starts only after the structure is correct.',
    group: 'FACULTY',
  },
  FACULTY_ENTRY: {
    key: 'FACULTY_ENTRY',
    title: 'HODs assign faculty',
    description: 'Primary/Secondary faculty, type and remarks.',
    why: 'The plan is incomplete until every section has faculty (or is marked TBD).',
    group: 'FACULTY',
  },
  REVIEW: {
    key: 'REVIEW',
    title: 'Deans review',
    description: 'Deans approve or return each department\'s plan.',
    why: 'Approval makes the department\'s plan official.',
    group: 'FACULTY',
  },
  LOCK: {
    key: 'LOCK',
    title: 'Lock the plan',
    description: 'Freeze the plan so it can no longer change.',
    why: 'A locked plan is safe to share and export.',
    group: 'FINISH',
  },
  EXPORT: {
    key: 'EXPORT',
    title: 'Export to Excel',
    description: 'Download the plan in the familiar Excel format.',
    why: 'Same tabs and columns as the manual workbook.',
    group: 'FINISH',
  },
};

export const JOURNEY_GROUPS = [
  {
    id: 'PREPARE',
    title: '1 Prepare',
    keys: ['LEDGER', 'SETUP'],
    color: '#3B82F6',
  },
  {
    id: 'GENERATE',
    title: '2 Generate the plan',
    keys: ['PREFLIGHT', 'DEMAND', 'COPY_FORWARD', 'SECTIONING', 'DATA_QUALITY'],
    color: '#8B5CF6',
  },
  {
    id: 'FACULTY',
    title: '3 Fill in faculty',
    keys: ['OPEN_FACULTY_ENTRY', 'FACULTY_ENTRY', 'REVIEW'],
    color: '#EC4899',
  },
  {
    id: 'FINISH',
    title: '4 Finish',
    keys: ['LOCK', 'EXPORT'],
    color: '#10B981',
  },
];

/**
 * Returns role-aware message and context for NextStepCard and NextStepBanner.
 *
 * @param {string} role - 'ADMIN' | 'HOD' | 'DEAN' | string
 * @param {object} readiness - { next_step_key, steps, roles, cycle }
 * @returns {object|null}
 */
export function nextStepFor(role, readiness) {
  if (!readiness || !readiness.next_step_key) return null;
  const nextKey = readiness.next_step_key;
  const stepInfo = JOURNEY_STEPS[nextKey] || {};
  const currentStep = (readiness.steps || []).find((s) => s.key === nextKey);

  const upperRole = String(role || '').toUpperCase();
  const isAdmin = upperRole === 'ADMIN';
  const isHod = upperRole === 'HOD';
  const isDean = upperRole === 'DEAN';

  // Role sentences
  let roleSentence = `Next: ${stepInfo.title}`;
  let waitingText = null;

  if (isAdmin) {
    if (nextKey === 'FACULTY_ENTRY') {
      const subs = currentStep?.metrics || {};
      const submitted = subs.submitted || 0;
      const total = subs.total || 0;
      waitingText = `Waiting for HODs — ${submitted} of ${total} departments have submitted`;
      roleSentence = waitingText;
    } else if (nextKey === 'REVIEW') {
      const awaiting = readiness.roles?.DEAN?.awaiting || 0;
      waitingText = `Waiting for Deans — ${awaiting} departments awaiting review`;
      roleSentence = waitingText;
    } else {
      roleSentence = `Next step: ${stepInfo.title}`;
    }
  } else if (isHod) {
    const hodDepts = readiness.roles?.HOD?.departments || [];
    if (hodDepts.length > 0) {
      const d = hodDepts[0];
      roleSentence = `Your department (${d.department}): ${d.pct}% assigned — assign faculty and submit`;
    } else {
      roleSentence = 'Assign faculty to your department sections and submit';
    }
  } else if (isDean) {
    const awaiting = readiness.roles?.DEAN?.awaiting || 0;
    roleSentence = `${awaiting} department${awaiting === 1 ? ' is' : 's are'} waiting for your review`;
  }

  return {
    key: nextKey,
    title: stepInfo.title || nextKey,
    description: stepInfo.description || '',
    why: stepInfo.why || '',
    cta: currentStep?.cta || null,
    roleSentence,
    waitingText,
    stale: Boolean(currentStep?.stale),
    stale_reason: currentStep?.stale_reason,
  };
}
