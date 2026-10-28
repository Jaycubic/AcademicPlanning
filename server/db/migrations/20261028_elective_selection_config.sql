-- server/db/migrations/20261028_elective_selection_config.sql
-- Forward Migration: Attach Elective Selection Configuration Directly to app.plan_cycle
--
-- Contract & Non-Negotiable Architecture (00_NON_NEGOTIABLE_ARCHITECTURE.md & 03_DOMAIN_AND_DATABASE_REFACTOR.md):
-- 1. Eliminates the secondary standalone cycle admin workflow.
-- 2. Anchors selection window, audience targeting (batches & specific students),
--    and credit policies directly to the existing integer app.plan_cycle(id).
-- 3. Fully non-destructive: preserves existing tables, historical submissions, and audit events.
-- 4. DO NOT run automatically at startup. For manual, reviewed execution by an authorized operator.

BEGIN;

SELECT pg_advisory_xact_lock(hashtext('academicplanning:electives-portal:schema-v2-forward'));

DO $preflight$
BEGIN
  IF to_regnamespace('app') IS NULL THEN
    RAISE EXCEPTION 'Required schema "app" does not exist';
  END IF;

  IF to_regclass('app.plan_cycle') IS NULL THEN
    RAISE EXCEPTION 'Required source table "app.plan_cycle" does not exist';
  END IF;
END;
$preflight$;

-- ── 1. Create plan_elective_selection_config ──────────────────────────────────
CREATE TABLE IF NOT EXISTS app.plan_elective_selection_config (
  id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  planning_cycle_id           integer NOT NULL UNIQUE
    REFERENCES app.plan_cycle(id) ON DELETE CASCADE,
  status                      text NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT', 'PUBLISHED', 'OPEN', 'PAUSED', 'CLOSED')),
  opens_at                    timestamptz NOT NULL,
  closes_at                   timestamptz NOT NULL,
  display_timezone            text NOT NULL DEFAULT 'Asia/Kolkata'
    CHECK (btrim(display_timezone) <> ''),
  target_mode                 text NOT NULL DEFAULT 'BATCHES'
    CHECK (target_mode IN ('BATCHES', 'STUDENTS', 'ALL')),
  target_batches              text[] NOT NULL DEFAULT '{}',
  target_students             text[] NOT NULL DEFAULT '{}',
  target_terms                text[] NOT NULL DEFAULT '{}',
  policy_by_program_level     jsonb NOT NULL DEFAULT '{
    "UG": {"minimum_target_credits": 18.00},
    "BDES": {"minimum_target_credits": 18.00},
    "PG": {"minimum_target_credits": 18.00},
    "MSC": {"minimum_target_credits": 18.00}
  }'::jsonb CHECK (jsonb_typeof(policy_by_program_level) = 'object'),
  maximum_elective_count      integer CHECK (maximum_elective_count IS NULL OR maximum_elective_count >= 0),
  group_rules                 jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(group_rules) = 'object'),
  published_at                timestamptz,
  published_by                integer,
  created_by                  integer,
  updated_by                  integer,
  row_version                 integer NOT NULL DEFAULT 1 CHECK (row_version > 0),
  created_at                  timestamptz NOT NULL DEFAULT now(),
  updated_at                  timestamptz NOT NULL DEFAULT now(),
  CHECK (closes_at > opens_at)
);

COMMENT ON TABLE app.plan_elective_selection_config IS
  'Elective selection configuration, audience scope, and publication window attached directly to app.plan_cycle.';

CREATE INDEX IF NOT EXISTS ix_plan_elective_selection_config_cycle
  ON app.plan_elective_selection_config (planning_cycle_id, status);

-- ── 2. Add planning_cycle_id to submission & audit tables if missing ──────────
DO $alter_submissions$
BEGIN
  IF to_regclass('app.elective_portal_student_submission') IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'app' AND table_name = 'elective_portal_student_submission'
        AND column_name = 'planning_cycle_id'
    ) THEN
      ALTER TABLE app.elective_portal_student_submission
        ADD COLUMN planning_cycle_id integer REFERENCES app.plan_cycle(id) ON DELETE RESTRICT;
    END IF;
  END IF;

  IF to_regclass('app.elective_portal_audit_event') IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'app' AND table_name = 'elective_portal_audit_event'
        AND column_name = 'planning_cycle_id'
    ) THEN
      ALTER TABLE app.elective_portal_audit_event
        ADD COLUMN planning_cycle_id integer REFERENCES app.plan_cycle(id) ON DELETE SET NULL;
    END IF;
  END IF;
END;
$alter_submissions$;

-- ── 3. Backfill from legacy app.elective_portal_cycle if present ──────────────
DO $backfill$
BEGIN
  IF to_regclass('app.elective_portal_cycle') IS NOT NULL THEN
    -- Backfill config from latest portal cycles
    INSERT INTO app.plan_elective_selection_config (
      planning_cycle_id, status, opens_at, closes_at, display_timezone,
      target_mode, target_batches, target_terms, published_at, published_by,
      created_by, updated_by, created_at, updated_at
    )
    SELECT DISTINCT ON (c.planning_cycle_id)
      c.planning_cycle_id,
      CASE WHEN c.status IN ('PUBLISHED', 'OPEN') THEN 'PUBLISHED'
           WHEN c.status = 'PAUSED' THEN 'PAUSED'
           WHEN c.status = 'CLOSED' THEN 'CLOSED'
           ELSE 'DRAFT' END,
      c.opens_at,
      c.closes_at,
      c.display_timezone,
      'BATCHES',
      ARRAY[c.batch]::text[],
      ARRAY[c.semester_norm]::text[],
      c.published_at,
      c.published_by,
      c.created_by,
      c.updated_by,
      c.created_at,
      c.updated_at
    FROM app.elective_portal_cycle c
    WHERE NOT EXISTS (
      SELECT 1 FROM app.plan_elective_selection_config esc
      WHERE esc.planning_cycle_id = c.planning_cycle_id
    )
    ORDER BY c.planning_cycle_id, c.created_at DESC;

    -- Backfill planning_cycle_id on submissions from cycle
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'app' AND table_name = 'elective_portal_student_submission'
        AND column_name = 'planning_cycle_id'
    ) THEN
      UPDATE app.elective_portal_student_submission s
      SET planning_cycle_id = c.planning_cycle_id
      FROM app.elective_portal_cycle c
      WHERE s.cycle_id = c.id AND s.planning_cycle_id IS NULL;
    END IF;

    -- Backfill planning_cycle_id on audit events
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'app' AND table_name = 'elective_portal_audit_event'
        AND column_name = 'planning_cycle_id'
    ) THEN
      UPDATE app.elective_portal_audit_event a
      SET planning_cycle_id = c.planning_cycle_id
      FROM app.elective_portal_cycle c
      WHERE a.cycle_id = c.id AND a.planning_cycle_id IS NULL;
    END IF;
  END IF;
END;
$backfill$;

COMMIT;

