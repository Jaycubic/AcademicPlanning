-- ---------------------------------------------------------------- 006 (Phase 1)
-- Headcount view used by Course Review (P8), Electives (P9), Capacity (P11) and the demand hand-off (P12).
-- "Counts" = ALLOCATED + SELECTED + FORCED, distinct students, for courses not DROPPED/FROZEN.
CREATE OR REPLACE VIEW app.v_plan_course_headcount AS
SELECT a.cycle_id, a.batch, a.semester_norm, a.course_code,
       max(a.course_title)  AS course_title,
       max(a.credits)       AS credits,
       max(a.attribute)     AS attribute,
       max(a.department)    AS department,
       max(a.area)          AS area,
       max(a.alloc_class)   AS alloc_class,
       count(DISTINCT a.student_id) FILTER (WHERE a.status IN ('ALLOCATED','SELECTED','FORCED'))               AS headcount,
       count(DISTINCT a.student_id) FILTER (WHERE a.status = 'ALLOCATED')                                      AS allocated,
       count(DISTINCT a.student_id) FILTER (WHERE a.status = 'ELIGIBLE')                                       AS eligible,
       count(DISTINCT a.student_id) FILTER (WHERE a.status = 'SELECTED')                                       AS selected,
       count(DISTINCT a.student_id) FILTER (WHERE a.status = 'FORCED')                                         AS forced,
       count(DISTINCT a.student_id) FILTER (WHERE a.status = 'BLOCKED_NEGATIVE' OR (cardinality(a.conflict_with) > 0 AND NOT a.conflict_ack AND a.status <> 'REMOVED')) AS conflicts,
       count(DISTINCT a.student_id) FILTER (WHERE a.status IN ('ALLOCATED','SELECTED','FORCED') AND a.source_type = 'MAJOR')           AS major_demand,
       count(DISTINCT a.student_id) FILTER (WHERE a.status IN ('ALLOCATED','SELECTED','FORCED') AND a.source_type = 'SECONDARY_MAJOR') AS secondary_major_demand,
       count(DISTINCT a.student_id) FILTER (WHERE a.status IN ('ALLOCATED','SELECTED','FORCED') AND a.source_type = 'MINOR')           AS minor_demand
FROM app.plan_allocation a
GROUP BY a.cycle_id, a.batch, a.semester_norm, a.course_code;
