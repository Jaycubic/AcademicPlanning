-- ---------------------------------------------------------------- 011
-- Headcount view: split CORE vs ELECTIVE and make a course DROP affect only the elective part.
--
-- A course can be CORE for some students and ELECTIVE for others in the same cycle/batch/semester.
-- A DROPPED decision removes the ELECTIVE students only; CORE students keep their headcount/demand.
--
-- Column order of the previous definition is preserved; new columns are appended at the end
-- (required by CREATE OR REPLACE VIEW). Run manually - never auto-run at service startup.
CREATE OR REPLACE VIEW app.v_plan_course_headcount AS
WITH live AS (
  SELECT a.*,
         -- true when this row is an ELECTIVE row of a course the admin has dropped/frozen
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
       -- appended columns
       count(DISTINCT a.student_id) FILTER (WHERE a.alloc_class = 'CORE'     AND a.status IN ('ALLOCATED','SELECTED','FORCED'))                              AS core_headcount,
       count(DISTINCT a.student_id) FILTER (WHERE a.alloc_class = 'ELECTIVE' AND a.status IN ('ALLOCATED','SELECTED','FORCED') AND NOT a.elective_dropped)   AS elective_headcount,
       count(DISTINCT a.student_id) FILTER (WHERE a.alloc_class = 'ELECTIVE' AND a.status = 'ELIGIBLE' AND NOT a.elective_dropped)                           AS elective_eligible,
       bool_or(a.alloc_class = 'CORE')     AS has_core,
       bool_or(a.alloc_class = 'ELECTIVE') AS has_elective
FROM live a
GROUP BY a.cycle_id, a.batch, a.semester_norm, a.course_code;
