-- Program Change: default approval policy (Majority Vote, MORE THAN 50% of approvers) plus the starting approver pool.
-- Data only, idempotent, additive. Apply manually after a verified backup (never at service startup).
--   psql ... -f 20261202_program_change_default_policy.sql
-- Pool members are looked up by email in app.users; an email that has no active user is skipped with a NOTICE.
BEGIN;

SELECT pg_advisory_xact_lock(hashtext('academicplanning:program-change:default-policy'));

DO $preflight$
BEGIN
  IF to_regclass('app.pc_policy') IS NULL OR to_regclass('app.pc_pool') IS NULL THEN
    RAISE EXCEPTION 'Apply 20261121_program_change_portal.sql first';
  END IF;
END;
$preflight$;

-- 0. "Default policy" flag (the service picks the default policy for a new window when the admin gives none) ----------
ALTER TABLE app.pc_policy ADD COLUMN IF NOT EXISTS is_default boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS uq_pc_policy_one_default ON app.pc_policy ((true)) WHERE is_default;

-- 1. Starting approver pool -------------------------------------------------------------------------------------------
INSERT INTO app.pc_pool (name, description)
SELECT 'Program Change Approvers',
       'Starting approver pool for testing. Edit membership in the admin console (Approver Pools).'
WHERE NOT EXISTS (SELECT 1 FROM app.pc_pool WHERE lower(btrim(name)) = lower('Program Change Approvers'));

DO $members$
DECLARE
  wanted text[] := ARRAY[
    'sandeep.yadav@flame.edu.in', 'shree.bhimanpelli@flame.edu.in', 'viraj@flame.edu.in',
    'daisy.pinto@flame.edu.in', 'vinodk@flame.edu.in', 'programoffice@flame.edu.in'];
  e text;
  uid integer;
  pid uuid;
BEGIN
  SELECT id INTO pid FROM app.pc_pool WHERE lower(btrim(name)) = lower('Program Change Approvers');
  FOREACH e IN ARRAY wanted LOOP
    SELECT id INTO uid FROM app.users WHERE lower(email) = e AND is_active = true ORDER BY id LIMIT 1;
    IF uid IS NULL THEN
      RAISE NOTICE 'No active user with email %, skipped', e;
    ELSE
      INSERT INTO app.pc_pool_member (pool_id, user_id) VALUES (pid, uid) ON CONFLICT DO NOTHING;
    END IF;
  END LOOP;
END;
$members$;

-- 2. Default policy: one step, strictly more than 50% of the pool must approve, and that step is final -----------------
INSERT INTO app.pc_policy (name, description)
SELECT 'Default - Majority Vote (more than 50%)',
       'Default policy: a request is approved when MORE THAN 50% of the approver pool approves.'
WHERE NOT EXISTS (SELECT 1 FROM app.pc_policy WHERE lower(btrim(name)) = lower('Default - Majority Vote (more than 50%)'));

-- final_authority MUST be false here: in the workflow engine a final-authority step is decided by ONE approval, which
-- would bypass the more-than-50% rule. With false, the step passes only when the percentage is reached.
INSERT INTO app.pc_policy_step (policy_id, step_order, name, pool_id, rule_type, percent, final_authority)
SELECT p.id, 1, 'Majority vote', pl.id, 'PERCENT_MORE_THAN', 50, false
FROM app.pc_policy p, app.pc_pool pl
WHERE lower(btrim(p.name)) = lower('Default - Majority Vote (more than 50%)')
  AND lower(btrim(pl.name)) = lower('Program Change Approvers')
  AND NOT EXISTS (SELECT 1 FROM app.pc_policy_step s WHERE s.policy_id = p.id);

-- Correct a step seeded by an earlier draft of this script (clone only; live never received it).
UPDATE app.pc_policy_step s
   SET final_authority = false
  FROM app.pc_policy p
 WHERE p.id = s.policy_id
   AND lower(btrim(p.name)) = lower('Default - Majority Vote (more than 50%)')
   AND s.step_order = 1 AND s.rule_type = 'PERCENT_MORE_THAN' AND s.percent = 50 AND s.final_authority;

-- Make it the default only when no other policy already is (never steals the flag from an admin's choice).
UPDATE app.pc_policy
   SET is_default = true
 WHERE lower(btrim(name)) = lower('Default - Majority Vote (more than 50%)')
   AND NOT EXISTS (SELECT 1 FROM app.pc_policy WHERE is_default);

COMMIT;
