-- ---------------------------------------------------------------- 007 (Phase 1)
-- Backfill stage rows for every cycle (new cycles insert them in code).
INSERT INTO app.plan_stage_state (cycle_id, stage_key)
SELECT c.id, s.k FROM app.plan_cycle c
CROSS JOIN (VALUES ('SETUP'),('CROSSLIST'),('ALLOCATION'),('COURSE_REVIEW'),('ELECTIVES'),
                   ('CAPACITY'),('SECTIONING'),('FACULTY'),('FINAL')) AS s(k)
ON CONFLICT (cycle_id, stage_key) DO NOTHING;
