export const GROUPS = {
  prepare: {
    label: 'Prepare',
    stages: ['SETUP'],
    path: '/planning/prepare',
  },
  allocate: {
    label: 'Allocate',
    stages: ['ALLOCATION', 'COURSE_REVIEW'],
    path: '/planning/allocate',
  },
  build: {
    label: 'Build',
    stages: ['ELECTIVES', 'SECTIONING', 'FACULTY', 'FINAL'],
    path: '/planning/build',
  },
};

export const SLUG_TO_KEY = {
  setup: 'SETUP',
  crosslist: 'SETUP',
  allocation: 'ALLOCATION',
  review: 'COURSE_REVIEW',
  electives: 'ELECTIVES',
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
  SECTIONING: 5,
  FACULTY: 6,
  FINAL: 7,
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
    how: ['Run allocation for the current scope.', 'Every elective is tagged to every eligible student.', 'Continue to Course Review when ready.'],
  },
  COURSE_REVIEW: {
    title: 'Course review',
    purpose: 'Check the headcount of every course (core and tagged electives) and decide which courses still run.',
    how: ['Review course headcounts by course and by batch.', 'Drop or reactivate electives that should not run.', 'Student Electives follows in Build once the counts are right.'],
  },
  ELECTIVES: {
    title: 'Student Electives',
    purpose: 'Match electives, resolve conflicts, and confirm course selections. Completing this step freezes demand for sectioning.',
    how: ['Review elective selections and conflicts.', 'Force-allocate when a valid exception is needed.', 'Complete the stage to freeze demand and move to Sectioning.'],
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
