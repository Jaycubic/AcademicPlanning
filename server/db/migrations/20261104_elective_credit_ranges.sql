-- Add semester total-credit ranges with batch, interdisciplinary, and student overrides.
-- Apply manually after 20261028_elective_selection_config.sql.

BEGIN;

SELECT pg_advisory_xact_lock(hashtext('academicplanning:electives:credit-ranges-v1'));

DO $preflight$
BEGIN
  IF to_regclass('app.plan_elective_selection_config') IS NULL THEN
    RAISE EXCEPTION 'Required table app.plan_elective_selection_config does not exist; apply 20261028_elective_selection_config.sql first';
  END IF;
END;
$preflight$;

ALTER TABLE app.plan_elective_selection_config
  ADD COLUMN IF NOT EXISTS credit_range_policies jsonb NOT NULL DEFAULT
    '{"default":{"minimum_credits":18,"maximum_credits":21},"batches":{},"major_minor":[],"students":{}}'::jsonb;

DO $constraint$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'app.plan_elective_selection_config'::regclass
      AND conname = 'ck_plan_elective_selection_credit_ranges_object'
  ) THEN
    ALTER TABLE app.plan_elective_selection_config
      ADD CONSTRAINT ck_plan_elective_selection_credit_ranges_object
      CHECK (jsonb_typeof(credit_range_policies) = 'object');
  END IF;
END;
$constraint$;

-- Retire the old program-level minimum targets without dropping the column
-- needed by binaries during a rolling deployment.
ALTER TABLE app.plan_elective_selection_config
  ALTER COLUMN policy_by_program_level SET DEFAULT '{}'::jsonb;

UPDATE app.plan_elective_selection_config
SET policy_by_program_level = '{}'::jsonb
WHERE policy_by_program_level <> '{}'::jsonb;

COMMENT ON COLUMN app.plan_elective_selection_config.credit_range_policies IS
  'Per-semester total-credit ranges. Resolution order: student, exact primary-major/minor pair, batch, then default.';

COMMIT;
