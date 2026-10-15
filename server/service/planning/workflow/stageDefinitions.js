// server/service/planning/workflow/stageDefinitions.js
'use strict';

const STAGE_DEFINITIONS = [
  {
    key: 'SETUP',
    label: 'Setup & Scope',
    order: 1,
    upstream: [],
    owns: 'Cycle scope, attribute rules, and cohort readiness configurations',
  },
  {
    key: 'CROSSLIST',
    label: 'Negative Cross-Listing',
    order: 2,
    upstream: ['SETUP'],
    owns: 'Cycle negative prerequisite and cross-listing rules',
  },
  {
    key: 'ALLOCATION',
    label: 'Core Allocation & Elective Tagging',
    order: 3,
    upstream: ['SETUP', 'CROSSLIST'],
    owns: 'Core course allocations and eligible elective student tags',
  },
  {
    key: 'COURSE_REVIEW',
    label: 'Course Review',
    order: 4,
    upstream: ['ALLOCATION'],
    owns: 'Course retention, drop, and freeze decisions with headcount audits',
  },
  {
    key: 'ELECTIVES',
    label: 'Electives Selection',
    order: 5,
    upstream: ['ALLOCATION', 'COURSE_REVIEW'],
    owns: 'Elective selections, forced student seats, and drop/retain actions',
  },
  {
    key: 'CAPACITY',
    label: 'Capacity Planning',
    order: 6,
    upstream: ['COURSE_REVIEW', 'ELECTIVES'],
    owns: 'Projected cohort headcounts and final capacity reconciliations',
  },
  {
    key: 'SECTIONING',
    label: 'Section Calculation',
    order: 7,
    upstream: ['CAPACITY'],
    owns: 'Section counts, capacities, and balanced distribution',
  },
  {
    key: 'FACULTY',
    label: 'Faculty Assignment',
    order: 8,
    upstream: ['SECTIONING'],
    owns: 'Faculty section assignments and workload allocations',
  },
  {
    key: 'FINAL',
    label: 'Final Review & Lock',
    order: 9,
    upstream: ['FACULTY'],
    owns: 'Final plan validation, sign-offs, and cycle baseline lock',
  },
];

const STAGE_KEYS = STAGE_DEFINITIONS.map(s => s.key);

const STAGE_UPSTREAM_MAP = STAGE_DEFINITIONS.reduce((acc, s) => {
  acc[s.key] = s.upstream;
  return acc;
}, {});

module.exports = {
  STAGE_DEFINITIONS,
  STAGE_KEYS,
  STAGE_UPSTREAM_MAP,
};
