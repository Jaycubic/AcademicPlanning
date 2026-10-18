-- ============================================================================
-- Migration: 008_bidirectional_negative_rules.sql
-- Purpose: Ensures mutual vice-versa direction for negative courses and
--          cross-listing rules (e.g. if MKTG201 conflicts with ADBR201,
--          then ADBR201 must also conflict with MKTG201).
-- ============================================================================

-- 1. Backfill reciprocal pairs for master app.negative_prerequisites
INSERT INTO app.negative_prerequisites (
  batch,
  major,
  minor,
  course_code,
  negative_prerequisites,
  created_at,
  updated_at
)
SELECT DISTINCT
  np.batch,
  np.major,
  np.minor,
  TRIM(UPPER(c.conflict_code)) AS course_code,
  TRIM(UPPER(np.course_code)) AS negative_prerequisites,
  NOW(),
  NOW()
FROM app.negative_prerequisites np,
LATERAL unnest(string_to_array(np.negative_prerequisites, ',')) AS c(conflict_code)
WHERE TRIM(c.conflict_code) <> ''
  AND TRIM(UPPER(c.conflict_code)) <> TRIM(UPPER(np.course_code))
  AND NOT EXISTS (
    SELECT 1 FROM app.negative_prerequisites existing
    WHERE existing.batch = np.batch
      AND COALESCE(existing.major, '') = COALESCE(np.major, '')
      AND COALESCE(existing.minor, '') = COALESCE(np.minor, '')
      AND TRIM(UPPER(existing.course_code)) = TRIM(UPPER(c.conflict_code))
      AND (
        TRIM(UPPER(existing.negative_prerequisites)) LIKE '%' || TRIM(UPPER(np.course_code)) || '%'
      )
  );

-- 2. Backfill reciprocal pairs for active snapshot app.plan_cross_listing_rules
INSERT INTO app.plan_cross_listing_rules (
  cycle_id,
  batch,
  major,
  minor,
  course_code,
  conflict_codes,
  source,
  status,
  note,
  created_at,
  updated_at
)
SELECT DISTINCT
  p.cycle_id,
  p.batch,
  p.major,
  p.minor,
  TRIM(UPPER(c.conflict_code)) AS course_code,
  ARRAY[TRIM(UPPER(p.course_code))]::text[] AS conflict_codes,
  'MANUAL' AS source,
  'ACTIVE' AS status,
  'Reciprocal rule backfilled for ' || TRIM(UPPER(p.course_code)) AS note,
  NOW(),
  NOW()
FROM app.plan_cross_listing_rules p,
LATERAL unnest(p.conflict_codes) AS c(conflict_code)
WHERE TRIM(c.conflict_code) <> ''
  AND TRIM(UPPER(c.conflict_code)) <> TRIM(UPPER(p.course_code))
  AND p.status = 'ACTIVE'
  AND NOT EXISTS (
    SELECT 1 FROM app.plan_cross_listing_rules existing
    WHERE existing.cycle_id = p.cycle_id
      AND existing.batch = p.batch
      AND COALESCE(existing.major, '') = COALESCE(p.major, '')
      AND COALESCE(existing.minor, '') = COALESCE(p.minor, '')
      AND TRIM(UPPER(existing.course_code)) = TRIM(UPPER(c.conflict_code))
  );

-- 3. If an existing reciprocal rule exists in plan_cross_listing_rules, merge the conflict_code into its array
UPDATE app.plan_cross_listing_rules target
SET
  conflict_codes = ARRAY(
    SELECT DISTINCT unnest(target.conflict_codes || ARRAY[TRIM(UPPER(source.course_code))])
  ),
  updated_at = NOW()
FROM app.plan_cross_listing_rules source,
LATERAL unnest(source.conflict_codes) AS sc(conflict_code)
WHERE target.cycle_id = source.cycle_id
  AND target.batch = source.batch
  AND COALESCE(target.major, '') = COALESCE(source.major, '')
  AND COALESCE(target.minor, '') = COALESCE(source.minor, '')
  AND TRIM(UPPER(target.course_code)) = TRIM(UPPER(sc.conflict_code))
  AND NOT (target.conflict_codes @> ARRAY[TRIM(UPPER(source.course_code))]);
