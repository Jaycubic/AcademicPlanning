-- ============================================================================
-- UI redesign — database migration & cleanup (schema "app")
-- Run by the USER, in the order described in phases/U8_database_cleanup_and_rollout.md
-- BACKUP FIRST:  pg_dump -Fc -f planning_backup_$(date +%F).dump <dbname>
-- ============================================================================

-- ------------------------------------------------------------- BLOCK A (before U7 deploy)
CREATE SCHEMA IF NOT EXISTS legacy_archive;

CREATE TABLE IF NOT EXISTS legacy_archive.migrated_cycles (
  cycle_id    integer PRIMARY KEY,
  old_status  text,
  had_offerings boolean,
  migrated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO legacy_archive.migrated_cycles (cycle_id, old_status, had_offerings)
SELECT c.id, c.status,
       EXISTS (SELECT 1 FROM app.plan_offering o WHERE o.cycle_id = c.id)
FROM app.plan_cycle c
WHERE c.workflow_version = 1
ON CONFLICT (cycle_id) DO NOTHING;

-- Make sure every cycle has its 9 stage rows
INSERT INTO app.plan_stage_state (cycle_id, stage_key)
SELECT c.id, s.k FROM app.plan_cycle c
CROSS JOIN (VALUES ('SETUP'),('CROSSLIST'),('ALLOCATION'),('COURSE_REVIEW'),('ELECTIVES'),
                   ('CAPACITY'),('SECTIONING'),('FACULTY'),('FINAL')) AS s(k)
ON CONFLICT (cycle_id, stage_key) DO NOTHING;

-- Cycles that already have offerings: the pre-sectioning stages are history
UPDATE app.plan_stage_state s
SET status = 'COMPLETED',
    completed_at = COALESCE(s.completed_at, now()),
    note = COALESCE(s.note, 'Migrated from v1'),
    updated_at = now()
WHERE s.stage_key IN ('SETUP','CROSSLIST','ALLOCATION','COURSE_REVIEW','ELECTIVES','CAPACITY')
  AND s.cycle_id IN (SELECT cycle_id FROM legacy_archive.migrated_cycles WHERE had_offerings);

UPDATE app.plan_cycle SET workflow_version = 2 WHERE workflow_version = 1;

-- VERIFY A
-- SELECT workflow_version, count(*) FROM app.plan_cycle GROUP BY 1;                       -- only 2
-- SELECT cycle_id, stage_key, status FROM app.plan_stage_state WHERE cycle_id IN (SELECT cycle_id FROM legacy_archive.migrated_cycles) ORDER BY 1, 2;

-- ------------------------------------------------------------- BLOCK B (after U7 is deployed and verified)
-- B0. Dependencies must be empty (expect ZERO rows from both queries):
-- SELECT dependent.relname FROM pg_depend d
--   JOIN pg_rewrite r ON d.objid = r.oid JOIN pg_class dependent ON r.ev_class = dependent.oid
--   JOIN pg_class src ON d.refobjid = src.oid
--  WHERE src.relname IN ('annexurestudentcourses','criteria') AND dependent.relname NOT IN ('annexurestudentcourses','criteria');
-- SELECT conname, conrelid::regclass FROM pg_constraint WHERE confrelid IN ('app.annexurestudentcourses'::regclass, 'app.criteria'::regclass);
--
-- B1. Optional dump of the two tables:
--   pg_dump -Fc -t app.annexurestudentcourses -t app.criteria -f legacy_ledger_$(date +%F).dump <dbname>

ALTER TABLE IF EXISTS app.annexurestudentcourses SET SCHEMA legacy_archive;
ALTER TABLE IF EXISTS app.criteria               SET SCHEMA legacy_archive;

-- VERIFY B: the application starts and Allocation/Course Review/Capacity work.
-- Rollback: ALTER TABLE legacy_archive.annexurestudentcourses SET SCHEMA app; ALTER TABLE legacy_archive.criteria SET SCHEMA app;

-- ------------------------------------------------------------- BLOCK C (≥ 2 weeks after B; irreversible)
-- DROP SCHEMA legacy_archive CASCADE;
-- ALTER TABLE app.plan_cycle DROP COLUMN IF EXISTS workflow_version;
