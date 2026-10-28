-- server/db/migrations/20261028_elective_submission_planning_key.sql
-- Phase 7/8 Migration: Wire elective_portal_student_submission to plan_cycle.id
--
-- Purpose:
--   The refactored Rust service now looks up submissions by planning_cycle_id
--   (integer, the existing plan_cycle PK) + student_id rather than by the
--   now-deprecated elective_portal_cycle UUID.
--
--   This migration:
--   1. Adds planning_cycle_id column to elective_portal_student_submission
--      (if it was not already added by 20261028_elective_selection_config.sql).
--   2. Backfills planning_cycle_id from elective_portal_cycle for all existing rows.
--   3. Adds UNIQUE (planning_cycle_id, student_id) constraint so the Rust upsert
--      ON CONFLICT clause works correctly.
--   4. Removes the old UNIQUE (cycle_id, student_id) constraint only after the
--      new constraint is in place and backfill is verified.
--   5. Similarly updates submission_item: the Rust service no longer requires the
--      candidate_snapshot_id FK (live allocation join replaces it), so that FK
--      reference is relaxed to allow NULL while legacy rows keep their value.
--
-- Safety:
--   - NO automatic execution at startup.
--   - Take a verified backup before running.
--   - Run manually by an authorized operator.
--   - The migration is idempotent (all steps guarded by IF NOT EXISTS / DO UPDATE).
--
-- Migration operator checklist:
--   1. Confirm all services are in a maintenance window or
--      rolling upgrade that can tolerate both old and new API versions.
--   2. Apply 20261027_electives_portal.sql first (if not applied).
--   3. Apply 20261028_elective_selection_config.sql next.
--   4. Apply THIS migration last.
--   5. Verify backfill: SELECT count(*) FROM app.elective_portal_student_submission
--      WHERE planning_cycle_id IS NULL;  → should return 0.
--   6. Deploy refactored Rust service binary.
--   7. Confirm /student/selection-windows returns data for known test students.

BEGIN;

SELECT pg_advisory_xact_lock(hashtext('academicplanning:electives-portal:schema-v3-submission-key'));

DO $preflight$
BEGIN
  IF to_regnamespace('app') IS NULL THEN
    RAISE EXCEPTION 'Required schema "app" does not exist';
  END IF;
  IF to_regclass('app.plan_cycle') IS NULL THEN
    RAISE EXCEPTION 'Required table app.plan_cycle does not exist';
  END IF;
  IF to_regclass('app.elective_portal_student_submission') IS NULL THEN
    RAISE EXCEPTION 'Table app.elective_portal_student_submission does not exist; apply 20261027 migration first';
  END IF;
END;
$preflight$;

-- ── 1. Add planning_cycle_id if missing ───────────────────────────────────────
DO $add_col$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'app'
      AND table_name   = 'elective_portal_student_submission'
      AND column_name  = 'planning_cycle_id'
  ) THEN
    ALTER TABLE app.elective_portal_student_submission
      ADD COLUMN planning_cycle_id integer
        REFERENCES app.plan_cycle(id) ON DELETE RESTRICT;
    RAISE NOTICE 'Added planning_cycle_id to elective_portal_student_submission';
  END IF;
END;
$add_col$;

-- ── 2. Backfill from legacy portal cycle rows ─────────────────────────────────
DO $backfill$
BEGIN
  IF to_regclass('app.elective_portal_cycle') IS NOT NULL THEN
    UPDATE app.elective_portal_student_submission s
       SET planning_cycle_id = c.planning_cycle_id
      FROM app.elective_portal_cycle c
     WHERE s.cycle_id = c.id
       AND s.planning_cycle_id IS NULL;

    RAISE NOTICE 'Backfilled % submission rows with planning_cycle_id',
      (SELECT count(*) FROM app.elective_portal_student_submission
       WHERE planning_cycle_id IS NOT NULL);
  END IF;

  -- Fail if any rows are still unresolved (manual intervention needed)
  IF EXISTS (
    SELECT 1 FROM app.elective_portal_student_submission
    WHERE planning_cycle_id IS NULL
  ) THEN
    RAISE EXCEPTION
      'Some elective_portal_student_submission rows have no planning_cycle_id '
      'and cannot be automatically resolved. Inspect cycle_id FKs manually.';
  END IF;
END;
$backfill$;

-- ── 3. Add NOT NULL constraint after verified backfill ────────────────────────
DO $not_null$
BEGIN
  -- Only add if column is still nullable
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'app'
      AND table_name   = 'elective_portal_student_submission'
      AND column_name  = 'planning_cycle_id'
      AND is_nullable  = 'YES'
  ) THEN
    ALTER TABLE app.elective_portal_student_submission
      ALTER COLUMN planning_cycle_id SET NOT NULL;
    RAISE NOTICE 'SET NOT NULL on planning_cycle_id';
  END IF;
END;
$not_null$;

-- ── 4. Add new UNIQUE (planning_cycle_id, student_id) ─────────────────────────
DO $new_unique$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'app.elective_portal_student_submission'::regclass
      AND conname   = 'uq_elective_submission_planning_student'
  ) THEN
    ALTER TABLE app.elective_portal_student_submission
      ADD CONSTRAINT uq_elective_submission_planning_student
        UNIQUE (planning_cycle_id, student_id);
    RAISE NOTICE 'Added UNIQUE (planning_cycle_id, student_id)';
  END IF;
END;
$new_unique$;

-- ── 5. Relax old UNIQUE (cycle_id, student_id) ───────────────────────────────
--  We KEEP the old (cycle_id, student_id) unique index as a non-unique index
--  for legacy read compatibility. It is converted to an ordinary index.
--  The old primary UNIQUE constraint is dropped only if the new one exists.
DO $drop_old_unique$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'app.elective_portal_student_submission'::regclass
      AND conname   = 'elective_portal_student_submission_cycle_id_student_id_key'
  ) AND EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'app.elective_portal_student_submission'::regclass
      AND conname   = 'uq_elective_submission_planning_student'
  ) THEN
    ALTER TABLE app.elective_portal_student_submission
      DROP CONSTRAINT elective_portal_student_submission_cycle_id_student_id_key;
    -- Create a plain index so existing queries by cycle_id still work
    CREATE INDEX IF NOT EXISTS ix_elective_submission_cycle_student
      ON app.elective_portal_student_submission (cycle_id, student_id);
    RAISE NOTICE 'Replaced old UNIQUE with plain index on (cycle_id, student_id)';
  END IF;
END;
$drop_old_unique$;

-- ── 6. submission_item: allow NULL candidate_snapshot_id for new-style items ──
--  New Rust submissions no longer write a candidate_snapshot_id (the snapshot
--  table is optional for live eligibility). Legacy items keep their non-null value.
DO $relax_snapshot_fk$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'app'
      AND table_name   = 'elective_portal_submission_item'
      AND column_name  = 'candidate_snapshot_id'
      AND is_nullable  = 'NO'
  ) THEN
    ALTER TABLE app.elective_portal_submission_item
      ALTER COLUMN candidate_snapshot_id DROP NOT NULL;
    RAISE NOTICE 'candidate_snapshot_id on submission_item is now nullable for new-style items';
  END IF;
END;
$relax_snapshot_fk$;

-- ── 7. Relax legacy cycle_id and version NOT NULL constraints for new submissions ─
DO $relax_legacy_columns$
BEGIN
  -- elective_portal_student_submission: cycle_id is now optional for new submissions
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'app' AND table_name = 'elective_portal_student_submission'
      AND column_name = 'cycle_id' AND is_nullable = 'NO'
  ) THEN
    ALTER TABLE app.elective_portal_student_submission
      ALTER COLUMN cycle_id DROP NOT NULL;
    RAISE NOTICE 'cycle_id on elective_portal_student_submission is now nullable';
  END IF;

  -- elective_portal_student_submission: default policy/candidate versions to 1
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'app' AND table_name = 'elective_portal_student_submission'
      AND column_name = 'current_policy_version' AND is_nullable = 'NO'
  ) THEN
    ALTER TABLE app.elective_portal_student_submission
      ALTER COLUMN current_policy_version DROP NOT NULL,
      ALTER COLUMN current_policy_version SET DEFAULT 1;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'app' AND table_name = 'elective_portal_student_submission'
      AND column_name = 'current_candidate_version' AND is_nullable = 'NO'
  ) THEN
    ALTER TABLE app.elective_portal_student_submission
      ALTER COLUMN current_candidate_version DROP NOT NULL,
      ALTER COLUMN current_candidate_version SET DEFAULT 1;
  END IF;

  -- elective_portal_submission_item: cycle_id and candidate_version now optional
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'app' AND table_name = 'elective_portal_submission_item'
      AND column_name = 'cycle_id' AND is_nullable = 'NO'
  ) THEN
    ALTER TABLE app.elective_portal_submission_item
      ALTER COLUMN cycle_id DROP NOT NULL;
    RAISE NOTICE 'cycle_id on elective_portal_submission_item is now nullable';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'app' AND table_name = 'elective_portal_submission_item'
      AND column_name = 'candidate_version' AND is_nullable = 'NO'
  ) THEN
    ALTER TABLE app.elective_portal_submission_item
      ALTER COLUMN candidate_version DROP NOT NULL,
      ALTER COLUMN candidate_version SET DEFAULT 1;
  END IF;

  -- elective_portal_audit_event: cycle_id optional
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'app' AND table_name = 'elective_portal_audit_event'
      AND column_name = 'cycle_id' AND is_nullable = 'NO'
  ) THEN
    ALTER TABLE app.elective_portal_audit_event
      ALTER COLUMN cycle_id DROP NOT NULL;
    RAISE NOTICE 'cycle_id on elective_portal_audit_event is now nullable';
  END IF;
END;
$relax_legacy_columns$;

-- ── 8. Re-wire submission_item FK to allow standalone submission_id ────────────
DO $rewire_submission_item_fk$
BEGIN
  -- Drop composite (submission_id, cycle_id) FK if present
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'app.elective_portal_submission_item'::regclass
      AND conname = 'elective_portal_submission_item_submission_id_cycle_id_fkey'
  ) THEN
    ALTER TABLE app.elective_portal_submission_item
      DROP CONSTRAINT elective_portal_submission_item_submission_id_cycle_id_fkey;
  END IF;

  -- Add direct single-column FK on submission_id if not present
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'app.elective_portal_submission_item'::regclass
      AND conname = 'fk_submission_item_submission'
  ) THEN
    ALTER TABLE app.elective_portal_submission_item
      ADD CONSTRAINT fk_submission_item_submission
        FOREIGN KEY (submission_id) REFERENCES app.elective_portal_student_submission(id) ON DELETE CASCADE;
    RAISE NOTICE 'Added fk_submission_item_submission directly on submission_id';
  END IF;

  -- Drop composite (candidate_snapshot_id, cycle_id, candidate_version) FK if present
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'app.elective_portal_submission_item'::regclass
      AND conname = 'elective_portal_submission_item_candidate_snapshot_id_cycle_i_fkey'
  ) THEN
    ALTER TABLE app.elective_portal_submission_item
      DROP CONSTRAINT elective_portal_submission_item_candidate_snapshot_id_cycle_i_fkey;
  END IF;
END;
$rewire_submission_item_fk$;

-- ── 9. Index for queries by planning_cycle_id ─────────────────────────────────
CREATE INDEX IF NOT EXISTS ix_elective_submission_planning_cycle_state
  ON app.elective_portal_student_submission (planning_cycle_id, state, updated_at DESC);

CREATE INDEX IF NOT EXISTS ix_elective_submission_item_sub_rev
  ON app.elective_portal_submission_item (submission_id, revision);

COMMIT;
