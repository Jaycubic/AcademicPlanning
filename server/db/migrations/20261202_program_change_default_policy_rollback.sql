-- Rolls back 20261202_program_change_default_policy.sql. Refuses if a window already uses the default policy.
BEGIN;

DO $guard$
BEGIN
  IF EXISTS (SELECT 1 FROM app.pc_window w JOIN app.pc_policy p ON p.id = w.policy_id
             WHERE lower(btrim(p.name)) = lower('Default - Majority Vote (more than 50%)')) THEN
    RAISE EXCEPTION 'A submission window uses the default policy; repoint or delete it first';
  END IF;
END;
$guard$;

DELETE FROM app.pc_policy WHERE lower(btrim(name)) = lower('Default - Majority Vote (more than 50%)');
DELETE FROM app.pc_pool WHERE lower(btrim(name)) = lower('Program Change Approvers');
DROP INDEX IF EXISTS app.uq_pc_policy_one_default;
ALTER TABLE app.pc_policy DROP COLUMN IF EXISTS is_default;

COMMIT;
