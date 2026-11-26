export const STAGE_ROUTE_MAP = {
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

export const STAGE_SLUG_MAP = Object.fromEntries(
  Object.entries(STAGE_ROUTE_MAP).map(([slug, key]) => [key, slug])
);
STAGE_SLUG_MAP.SETUP = 'setup';

export const getStageKeyFromSlug = (slug) => {
  if (!slug) return null;
  const normalized = String(slug).trim().toLowerCase();
  return STAGE_ROUTE_MAP[normalized] ?? null;
};

export const getStageSlug = (stageKey) => {
  if (!stageKey) return 'setup';
  const key = String(stageKey).trim().toUpperCase();
  return STAGE_SLUG_MAP[key] ?? String(stageKey).toLowerCase();
};
