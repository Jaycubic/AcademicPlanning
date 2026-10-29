-- Course Electives authentication audit and delivery history.
-- Apply manually after 20261027_electives_portal.sql; the service never migrates
-- the database automatically.

BEGIN;

SELECT pg_advisory_xact_lock(hashtext('academicplanning:electives-portal:auth-audit-v1'));

DO $preflight$
BEGIN
  IF to_regnamespace('app') IS NULL THEN
    RAISE EXCEPTION 'Required schema app does not exist';
  END IF;

  IF to_regclass('app.elective_portal_auth_challenge') IS NULL THEN
    RAISE EXCEPTION 'Apply 20261027_electives_portal.sql before this migration';
  END IF;
END;
$preflight$;

CREATE TABLE app.elective_portal_auth_event (
  id            bigserial PRIMARY KEY,
  student_id    text,
  event_type    text NOT NULL CHECK (event_type IN (
    'CODE_REQUESTED',
    'CODE_RESENT',
    'LOGIN_FAILED',
    'LOGIN_SUCCESS',
    'LOGOUT',
    'EMAIL_ACCEPTED',
    'EMAIL_DELIVERY_FAILED'
  )),
  challenge_id  uuid,
  session_id    uuid,
  occurred_at   timestamptz NOT NULL DEFAULT now(),
  ip_hash       bytea CHECK (ip_hash IS NULL OR octet_length(ip_hash) = 32),
  details       jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(details) = 'object')
);

COMMENT ON TABLE app.elective_portal_auth_event IS
  'Append-only Course Electives authentication and email delivery audit. Never store OTPs, full email addresses, raw IP addresses, or session tokens.';

CREATE INDEX ix_elective_portal_auth_event_student_time
  ON app.elective_portal_auth_event (student_id, occurred_at DESC);

CREATE INDEX ix_elective_portal_auth_event_type_time
  ON app.elective_portal_auth_event (event_type, occurred_at DESC);

CREATE FUNCTION app.elective_portal_auth_event_reject_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
BEGIN
  RAISE EXCEPTION 'Elective authentication audit events are append-only';
  RETURN NULL;
END;
$function$;

CREATE TRIGGER trg_elective_portal_auth_event_append_only
  BEFORE UPDATE OR DELETE ON app.elective_portal_auth_event
  FOR EACH ROW
  EXECUTE FUNCTION app.elective_portal_auth_event_reject_mutation();

UPDATE app.elective_portal_auth_challenge
SET expires_at = LEAST(expires_at, created_at + interval '5 minutes'),
    state = CASE
      WHEN created_at + interval '5 minutes' <= now() THEN 'EXPIRED'
      ELSE state
    END
WHERE state = 'PENDING'
  AND expires_at > created_at + interval '5 minutes';

COMMIT;
