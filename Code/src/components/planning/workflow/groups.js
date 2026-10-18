export const GROUPS = {
  prepare: {
    label: 'Prepare',
    stages: ['SETUP', 'CROSSLIST'],
    path: '/planning/prepare',
  },
  allocate: {
    label: 'Allocate',
    stages: ['ALLOCATION', 'COURSE_REVIEW', 'ELECTIVES', 'CAPACITY'],
    path: '/planning/allocate',
  },
  build: {
    label: 'Build',
    stages: ['SECTIONING', 'FACULTY', 'FINAL'],
    path: '/planning/build',
  },
};

export const SLUG_TO_KEY = {
  setup: 'SETUP',
  crosslist: 'CROSSLIST',
  allocation: 'ALLOCATION',
  review: 'COURSE_REVIEW',
  electives: 'ELECTIVES',
  capacity: 'CAPACITY',
  sectioning: 'SECTIONING',
  faculty: 'FACULTY',
  final: 'FINAL',
};

export const KEY_TO_SLUG = Object.fromEntries(
  Object.entries(SLUG_TO_KEY).map(([slug, key]) => [key, slug])
);

export const STAGE_NUMBER = {
  SETUP: 1,
  CROSSLIST: 2,
  ALLOCATION: 3,
  COURSE_REVIEW: 4,
  ELECTIVES: 5,
  CAPACITY: 6,
  SECTIONING: 7,
  FACULTY: 8,
  FINAL: 9,
};

export const STAGE_COPY = {
  SETUP: {
    title: 'Setup',
    purpose: 'Set the scope, defaults, and readiness checks before allocation.',
    how: ['Confirm the student batches in scope.', 'Set the course rules and defaults.', 'Resolve blockers before moving on.'],
  },
  CROSSLIST: {
    title: 'Cross-listing',
    purpose: 'Review the rules that stop students taking incompatible courses.',
    how: ['Check the current rules for the selected batches.', 'Add, disable or restore rules when needed.', 'Agree to continue to allocation.'],
  },
  ALLOCATION: {
    title: 'Allocation',
    purpose: 'Allocate core courses and tag electives for the active cohort.',
    how: ['Run allocation for the current scope.', 'Review any conflicts before continuing.', 'Complete the stage to unlock review.'],
  },
  COURSE_REVIEW: {
    title: 'Course review',
    purpose: 'Decide which courses still run and which need attention.',
    how: ['Review course-level totals and batch effects.', 'Block or freeze core-only decisions.', 'Move to electives when the list is ready.'],
  },
  ELECTIVES: {
    title: 'Electives',
    purpose: 'Match electives, resolve conflicts, and confirm course selections.',
    how: ['Review elective selections and conflicts.', 'Force-allocate when a valid exception is needed.', 'Complete the elective stage.'],
  },
  CAPACITY: {
    title: 'Capacity',
    purpose: 'Set capacity, reconcile drift, and freeze demand for sectioning.',
    how: ['Review course capacity against expected demand.', 'Reconcile drift and section counts.', 'Freeze the demand snapshot.'],
  },
  SECTIONING: {
    title: 'Sectioning',
    purpose: 'Generate and validate section assignments for the planned offerings.',
    how: ['Run section generation for the staged demand.', 'Validate findings before the next step.', 'Complete the sectioning stage.'],
  },
  FACULTY: {
    title: 'Faculty',
    purpose: 'Assign faculty and confirm submissions for the active scope.',
    how: ['Review assignments by department or scope.', 'Submit faculty entry when ready.', 'Move to final approval.'],
  },
  FINAL: {
    title: 'Final',
    purpose: 'Approve, export, and lock the cycle when all work is complete.',
    how: ['Review approval state and open findings.', 'Export the final workbook if required.', 'Lock the cycle when ready.'],
  },
};

export const deriveStatus = (stage) => {
  if (!stage) return 'todo';
  if (stage.is_blocked) return 'blocked';
  if (stage.status === 'IN_PROGRESS' || stage.status === 'REOPENED') return 'current';
  if (stage.status === 'COMPLETED' && stage.is_stale) return 'stale';
  if (stage.status === 'COMPLETED') return 'done';
  return 'todo';
};
