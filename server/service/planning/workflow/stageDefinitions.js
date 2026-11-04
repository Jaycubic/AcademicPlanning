// server/service/planning/workflow/stageDefinitions.js
'use strict';

const STAGE_DEFINITIONS = [
  {
    key: 'SETUP',
    label: 'Setup',
    order: 1,
    upstream: [],
    owns: 'Batch scope, data readiness, and negative cross-listing rules',
  },
  {
    key: 'ALLOCATION',
    label: 'Core Allocation & Elective Tagging',
    order: 2,
    upstream: ['SETUP'],
    owns: 'Core course allocations and eligible elective student tags',
  },
  {
    key: 'COURSE_REVIEW',
    label: 'Course Review',
    order: 3,
    upstream: ['SETUP'],
    owns: 'Course retention, drop, and freeze decisions with headcount audits',
  },
  {
    key: 'ELECTIVES',
    label: 'Student Electives Selection',
    order: 4,
    upstream: ['SETUP'],
    owns: 'Elective selections, forced student seats, and drop/retain actions',
  },
  {
    key: 'CAPACITY',
    label: 'Capacity Planning',
    order: 5,
    upstream: ['SETUP'],
    owns: 'Projected batch headcounts and final capacity reconciliations',
  },
  {
    key: 'SECTIONING',
    label: 'Section Calculation',
    order: 6,
    upstream: ['CAPACITY'],
    owns: 'Section counts, capacities, and balanced distribution',
  },
  {
    key: 'FACULTY',
    label: 'Faculty Assignment',
    order: 7,
    upstream: ['SECTIONING'],
    owns: 'Faculty section assignments and workload allocations',
  },
  {
    key: 'FINAL',
    label: 'Final Review & Lock',
    order: 8,
    upstream: ['FACULTY'],
    owns: 'Final plan validation, sign-offs, and cycle baseline lock',
  },
];

const STAGE_KEYS = STAGE_DEFINITIONS.map(s => s.key);

const STAGE_UPSTREAM_MAP = STAGE_DEFINITIONS.reduce((acc, s) => {
  acc[s.key] = s.upstream;
  return acc;
}, {});

const STAGE_STALE_UPSTREAM_MAP = {
  ...STAGE_UPSTREAM_MAP,
  CAPACITY: ['SETUP', 'ALLOCATION', 'COURSE_REVIEW', 'ELECTIVES'],
};

module.exports = {
  STAGE_DEFINITIONS,
  STAGE_KEYS,
  STAGE_UPSTREAM_MAP,
  STAGE_STALE_UPSTREAM_MAP,
};
