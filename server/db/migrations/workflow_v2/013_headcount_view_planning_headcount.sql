-- ---------------------------------------------------------------- 013
-- Headcount view: add PLANNING headcount, i.e. what the plan has to seat.
--
-- Every elective is tagged to every eligible student at allocation time (status ELIGIBLE). Until Student Electives
-- (Build stage) is COMPLETED those tagged students are the demand for that elective, so planning_headcount counts
-- them. Once Student Electives is COMPLETED the selection is final: only ALLOCATED / SELECTED / FORCED students count.
-- A DROPPED/FROZEN elective contributes nothing (same rule as the existing columns).
--
-- Same definition as 012 plus two appended columns (CREATE OR REPLACE VIEW only allows appending).
-- Run manually - never auto-run at service startup.
BEGIN;

CREATE OR REPLACE VIEW app.v_plan_course_headcount AS
WITH live AS (
  SELECT a.*,
         (a.alloc_class = 'ELECTIVE' AND d.decision IN ('DROPPED','FROZEN')) AS elective_dropped,
         EXISTS (
           SELECT 1 FROM app.plan_stage_state s
            WHERE s.cycle_id = a.cycle_id AND s.stage_key = 'ELECTIVES' AND s.status = 'COMPLETED'
         ) AS electives_final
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
       array_remove(array_agg(DISTINCT a.short_name ORDER BY a.short_name), NULL) AS short_names,
       -- appended in 013
       count(DISTINCT a.student_id) FILTER (WHERE NOT a.elective_dropped AND (
             a.status IN ('ALLOCATED','SELECTED','FORCED')
          OR (a.status = 'ELIGIBLE' AND NOT a.electives_final)))                                                               AS planning_headcount,
       count(DISTINCT a.student_id) FILTER (WHERE a.alloc_class = 'ELECTIVE' AND NOT a.elective_dropped AND (
             a.status IN ('ALLOCATED','SELECTED','FORCED')
          OR (a.status = 'ELIGIBLE' AND NOT a.electives_final)))                                                               AS elective_planning_headcount
FROM live a
GROUP BY a.cycle_id, a.batch, a.semester_norm, a.course_code;

COMMIT;
