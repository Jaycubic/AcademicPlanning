export const GROUPS = {
  prepare: {
    label: 'Prepare',
    stages: ['SETUP'],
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
  crosslist: 'SETUP',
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
KEY_TO_SLUG.SETUP = 'setup';

export const STAGE_NUMBER = {
  SETUP: 1,
  ALLOCATION: 2,
  COURSE_REVIEW: 3,
  ELECTIVES: 4,
  CAPACITY: 5,
  SECTIONING: 6,
  FACULTY: 7,
  FINAL: 8,
};

export const STAGE_COPY = {
  SETUP: {
    title: 'Setup',
    purpose: 'Set batch scope, review readiness, and finish negative cross-listing before allocation.',
    how: ['Confirm the student batches in scope.', 'Review negative cross-listing rules.', 'Complete Setup after cross-listing is reviewed.'],
  },
  ALLOCATION: {
    title: 'Allocation',
    purpose: 'Allocate core courses and tag electives for the active batches.',
    how: ['Run allocation for the current scope.', 'Review any conflicts before continuing.', 'Continue to Course Review when ready.'],
  },
  COURSE_REVIEW: {
    title: 'Course review',
    purpose: 'Decide which courses still run and which need attention.',
    how: ['Review course-level totals and batch effects.', 'Block or freeze core-only decisions.', 'Move to electives when the list is ready.'],
  },
  ELECTIVES: {
    title: 'Student Electives',
    purpose: 'Match electives, resolve conflicts, and confirm course selections.',
    how: ['Review elective selections and conflicts.', 'Force-allocate when a valid exception is needed.', 'Continue to Capacity Planning when ready.'],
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
