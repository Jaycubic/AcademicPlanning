-- ---------------------------------------------------------------- 012
-- Carry the Annexure "short name" (MjCo, MjEl, MnCo, MnEl, ...) and the student's
-- Major / Secondary Major / Minor through allocation so Program Office can review them.
--
--   MjCo = Major Core      MjEl = Major Elective
--   MnCo = Minor Core      MnEl = Minor Elective
--   (other Annexure values such as FnCo, ExLg, UoK*, Co, El are carried as-is)
--
-- Run manually, BEFORE deploying the matching server code. Safe to re-run (idempotent).
-- Does not run automatically at service startup.
--
-- Sections:
--   1. plan_allocation: new columns + indexes
--   2. Backfill existing rows (short_name from annexure, student profile from studentsmajorminor)
--   3. v_plan_course_headcount: append short_names (keeps every earlier column in place)

BEGIN;

-- 1. Columns ---------------------------------------------------------------
ALTER TABLE app.plan_allocation
  ADD COLUMN IF NOT EXISTS short_name             text,
  ADD COLUMN IF NOT EXISTS student_major          text,
  ADD COLUMN IF NOT EXISTS student_secondary_major text,
  ADD COLUMN IF NOT EXISTS student_minor          text;

COMMENT ON COLUMN app.plan_allocation.short_name IS
  'Annexure short_name of the allocated row: MjCo/MjEl/MnCo/MnEl (major/minor core/elective) or another Annexure code.';
COMMENT ON COLUMN app.plan_allocation.student_major IS
  'Student major at allocation time (same resolution as the allocation engine: degree audit, then studentsmajorminor).';
COMMENT ON COLUMN app.plan_allocation.student_secondary_major IS 'Student secondary major at allocation time.';
COMMENT ON COLUMN app.plan_allocation.student_minor IS 'Student minor at allocation time.';

CREATE INDEX IF NOT EXISTS idx_plan_allocation_cycle_short_name
  ON app.plan_allocation (cycle_id, short_name);

-- 2. Backfill ----------------------------------------------------------------
UPDATE app.plan_allocation pa
   SET short_name = NULLIF(BTRIM(a.short_name), '')
  FROM app.annexure a
 WHERE a.id = pa.annexure_id
   AND pa.short_name IS NULL;

-- Student profile: best-effort for existing rows. The next allocation run overwrites these with the
-- engine's own resolution (audit-first); until then this uses studentsmajorminor directly.
UPDATE app.plan_allocation pa
   SET student_major           = COALESCE(pa.student_major,           NULLIF(BTRIM(s.major), '')),
       student_secondary_major = COALESCE(pa.student_secondary_major, NULLIF(BTRIM(s.secondary_major), '')),
       student_minor           = COALESCE(pa.student_minor,           NULLIF(BTRIM(s.minor), ''))
  FROM app.studentsmajorminor s
 WHERE s.student_id = pa.student_id
   AND (pa.student_major IS NULL OR pa.student_secondary_major IS NULL OR pa.student_minor IS NULL);

-- 3. Headcount view ------------------------------------------------------------
-- Same definition as 011 plus one appended column: short_names (distinct codes for the course/batch/semester).
CREATE OR REPLACE VIEW app.v_plan_course_headcount AS
WITH live AS (
  SELECT a.*,
         (a.alloc_class = 'ELECTIVE' AND d.decision IN ('DROPPED','FROZEN')) AS elective_dropped
  FROM app.plan_allocation a
  LEFT JOIN app.plan_course_decision d
    ON d.cycle_id = a.cycle_id
   AND d.batch = a.batch
   AND d.semester_norm = a.semester_norm
   AND d.course_code = a.course_code
)
SELECT a.cycle_id, a.batch, a.semester_norm, a.course_code,
       max(a.course_title)  AS course_title,
       max(a.credits)       AS credits,
       max(a.attribute)     AS attribute,
       max(a.department)    AS department,
       max(a.area)          AS area,
       max(a.alloc_class)   AS alloc_class,
       count(DISTINCT a.student_id) FILTER (WHERE a.status IN ('ALLOCATED','SELECTED','FORCED') AND NOT a.elective_dropped) AS headcount,
       count(DISTINCT a.student_id) FILTER (WHERE a.status = 'ALLOCATED' AND NOT a.elective_dropped)                       AS allocated,
       count(DISTINCT a.student_id) FILTER (WHERE a.status = 'ELIGIBLE'  AND NOT a.elective_dropped)                       AS eligible,
       count(DISTINCT a.student_id) FILTER (WHERE a.status = 'SELECTED'  AND NOT a.elective_dropped)                       AS selected,
       count(DISTINCT a.student_id) FILTER (WHERE a.status = 'FORCED'    AND NOT a.elective_dropped)                       AS forced,
       count(DISTINCT a.student_id) FILTER (WHERE a.status = 'BLOCKED_NEGATIVE' OR (cardinality(a.conflict_with) > 0 AND NOT a.conflict_ack AND a.status <> 'REMOVED')) AS conflicts,
       count(DISTINCT a.student_id) FILTER (WHERE a.status IN ('ALLOCATED','SELECTED','FORCED') AND NOT a.elective_dropped AND a.source_type = 'MAJOR')           AS major_demand,
       count(DISTINCT a.student_id) FILTER (WHERE a.status IN ('ALLOCATED','SELECTED','FORCED') AND NOT a.elective_dropped AND a.source_type = 'SECONDARY_MAJOR') AS secondary_major_demand,
       count(DISTINCT a.student_id) FILTER (WHERE a.status IN ('ALLOCATED','SELECTED','FORCED') AND NOT a.elective_dropped AND a.source_type = 'MINOR')           AS minor_demand,
       count(DISTINCT a.student_id) FILTER (WHERE a.alloc_class = 'CORE'     AND a.status IN ('ALLOCATED','SELECTED','FORCED'))                              AS core_headcount,
       count(DISTINCT a.student_id) FILTER (WHERE a.alloc_class = 'ELECTIVE' AND a.status IN ('ALLOCATED','SELECTED','FORCED') AND NOT a.elective_dropped)   AS elective_headcount,
       count(DISTINCT a.student_id) FILTER (WHERE a.alloc_class = 'ELECTIVE' AND a.status = 'ELIGIBLE' AND NOT a.elective_dropped)                           AS elective_eligible,
       bool_or(a.alloc_class = 'CORE')     AS has_core,
       bool_or(a.alloc_class = 'ELECTIVE') AS has_elective,
       -- appended in 012
       array_remove(array_agg(DISTINCT a.short_name ORDER BY a.short_name), NULL) AS short_names
FROM live a
GROUP BY a.cycle_id, a.batch, a.semester_norm, a.course_code;

COMMIT;
