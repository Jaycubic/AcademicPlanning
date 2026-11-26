BEGIN;
DROP TABLE IF EXISTS app.pc_audit_event, app.pc_vote, app.pc_request_step, app.pc_request,
  app.pc_window, app.pc_policy_step, app.pc_policy, app.pc_pool_member, app.pc_pool CASCADE;
DROP SEQUENCE IF EXISTS app.pc_request_no_seq;
DROP FUNCTION IF EXISTS app.pc_audit_event_reject_mutation();
COMMIT;
