-- Program Change Portal schema v1. Additive only. Apply manually after a verified backup.
-- The service never migrates the database at startup.
BEGIN;

SELECT pg_advisory_xact_lock(hashtext('academicplanning:program-change:schema-v1'));

DO $preflight$
BEGIN
  IF to_regnamespace('app') IS NULL THEN
    RAISE EXCEPTION 'Required schema app does not exist';
  END IF;
  IF to_regclass('app.elective_portal_session') IS NULL THEN
    RAISE EXCEPTION 'Apply 20261027_electives_portal.sql first (student sessions are reused)';
  END IF;
  IF to_regclass('app.users') IS NULL THEN
    RAISE EXCEPTION 'Required table app.users does not exist';
  END IF;
  IF to_regprocedure('gen_random_uuid()') IS NULL THEN
    RAISE EXCEPTION 'gen_random_uuid() is required';
  END IF;
END;
$preflight$;

-- 1. Approver pools ---------------------------------------------------------
CREATE TABLE app.pc_pool (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL CHECK (btrim(name) <> ''),
  description text,
  is_active   boolean NOT NULL DEFAULT true,
  created_by  integer,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_pc_pool_name ON app.pc_pool (lower(btrim(name)));

CREATE TABLE app.pc_pool_member (
  pool_id  uuid    NOT NULL REFERENCES app.pc_pool(id) ON DELETE CASCADE,
  user_id  integer NOT NULL,
  added_by integer,
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (pool_id, user_id)
);
CREATE INDEX ix_pc_pool_member_user ON app.pc_pool_member (user_id);

-- 2. Approval policies --------------------------------------------------------
CREATE TABLE app.pc_policy (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL CHECK (btrim(name) <> ''),
  description text,
  is_active   boolean NOT NULL DEFAULT true,
  created_by  integer,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  row_version integer NOT NULL DEFAULT 1 CHECK (row_version > 0)
);
CREATE UNIQUE INDEX uq_pc_policy_name ON app.pc_policy (lower(btrim(name)));

CREATE TABLE app.pc_policy_step (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  policy_id       uuid NOT NULL REFERENCES app.pc_policy(id) ON DELETE CASCADE,
  step_order      integer NOT NULL CHECK (step_order > 0),
  name            text NOT NULL CHECK (btrim(name) <> ''),
  pool_id         uuid NOT NULL REFERENCES app.pc_pool(id) ON DELETE RESTRICT,
  rule_type       text NOT NULL CHECK (rule_type IN ('ANY_N','ALL','PERCENT_AT_LEAST','PERCENT_MORE_THAN')),
  required_count  integer,
  percent         integer,
  final_authority boolean NOT NULL DEFAULT false,
  UNIQUE (policy_id, step_order),
  CHECK (
    (rule_type = 'ANY_N' AND required_count >= 1 AND percent IS NULL)
    OR (rule_type = 'ALL' AND required_count IS NULL AND percent IS NULL)
    OR (rule_type IN ('PERCENT_AT_LEAST','PERCENT_MORE_THAN') AND percent BETWEEN 1 AND 100 AND required_count IS NULL)
  )
);

-- 3. Submission windows --------------------------------------------------------
CREATE TABLE app.pc_window (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title         text NOT NULL CHECK (btrim(title) <> ''),
  academic_year text NOT NULL CHECK (academic_year ~ '^[0-9]{4}-[0-9]{2}$'),
  opens_at      timestamptz NOT NULL,
  closes_at     timestamptz NOT NULL,
  policy_id     uuid NOT NULL REFERENCES app.pc_policy(id) ON DELETE RESTRICT,
  status        text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','OPEN','CLOSED')),
  created_by    integer,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (closes_at > opens_at)
);

-- 4. Requests --------------------------------------------------------------------
CREATE SEQUENCE app.pc_request_no_seq;

CREATE TABLE app.pc_request (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_no             text NOT NULL UNIQUE,
  window_id              uuid NOT NULL REFERENCES app.pc_window(id) ON DELETE RESTRICT,
  student_id             text NOT NULL CHECK (btrim(student_id) <> ''),
  student_name           text,
  student_email          text,
  batch                  text NOT NULL,
  current_year           integer CHECK (current_year BETWEEN 1 AND 4),
  change_type            text NOT NULL CHECK (change_type IN ('MAJOR','MINOR','MAJOR_AND_MINOR')),
  current_major          text,
  current_secondary_major text,
  current_minor          text,
  requested_major        text,
  requested_minor        text,
  reason                 text NOT NULL CHECK (btrim(reason) <> ''),
  snapshot               jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
  proposal               jsonb NOT NULL CHECK (jsonb_typeof(proposal) = 'object'),
  policy_id              uuid NOT NULL,
  policy_name            text NOT NULL,
  status                 text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING','APPROVED','REJECTED','WITHDRAWN','APPLIED')),
  current_step_order     integer,
  submitted_at           timestamptz NOT NULL DEFAULT now(),
  decided_at             timestamptz,
  decided_by             integer,
  decision_note          text,
  applied_at             timestamptz,
  applied_by             integer,
  applied_note           text,
  row_version            integer NOT NULL DEFAULT 1 CHECK (row_version > 0),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (change_type = 'MAJOR' AND requested_major IS NOT NULL AND requested_minor IS NULL)
    OR (change_type = 'MINOR' AND requested_minor IS NOT NULL AND requested_major IS NULL)
    OR (change_type = 'MAJOR_AND_MINOR' AND requested_major IS NOT NULL AND requested_minor IS NOT NULL)
  )
);
CREATE UNIQUE INDEX uq_pc_request_one_pending ON app.pc_request (student_id) WHERE status = 'PENDING';
CREATE INDEX ix_pc_request_status_time ON app.pc_request (status, submitted_at DESC);
CREATE INDEX ix_pc_request_student ON app.pc_request (student_id, submitted_at DESC);

CREATE TABLE app.pc_request_step (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id      uuid NOT NULL REFERENCES app.pc_request(id) ON DELETE CASCADE,
  step_order      integer NOT NULL CHECK (step_order > 0),
  name            text NOT NULL,
  rule_type       text NOT NULL CHECK (rule_type IN ('ANY_N','ALL','PERCENT_AT_LEAST','PERCENT_MORE_THAN')),
  percent         integer,
  required_count  integer NOT NULL CHECK (required_count >= 1),
  final_authority boolean NOT NULL DEFAULT false,
  pool_id         uuid,
  pool_name       text NOT NULL,
  member_ids      integer[] NOT NULL CHECK (cardinality(member_ids) >= 1),
  state           text NOT NULL DEFAULT 'WAITING'
    CHECK (state IN ('WAITING','ACTIVE','PASSED','FAILED','SKIPPED')),
  started_at      timestamptz,
  completed_at    timestamptz,
  UNIQUE (request_id, step_order)
);

CREATE TABLE app.pc_vote (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id    uuid NOT NULL REFERENCES app.pc_request(id) ON DELETE CASCADE,
  step_id       uuid NOT NULL REFERENCES app.pc_request_step(id) ON DELETE CASCADE,
  voter_user_id integer NOT NULL,
  voter_name    text NOT NULL,
  decision      text NOT NULL CHECK (decision IN ('APPROVE','REJECT')),
  comment       text,
  voted_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (step_id, voter_user_id)
);
CREATE INDEX ix_pc_vote_voter ON app.pc_vote (voter_user_id);

-- 5. Append-only audit ----------------------------------------------------------
CREATE TABLE app.pc_audit_event (
  id          bigserial PRIMARY KEY,
  request_id  uuid,
  actor_type  text NOT NULL CHECK (actor_type IN ('STUDENT','STAFF','SYSTEM')),
  actor_id    text,
  event_type  text NOT NULL CHECK (event_type IN (
    'REQUEST_SUBMITTED','REQUEST_WITHDRAWN','STEP_ACTIVATED','VOTE_CAST','STEP_PASSED','STEP_FAILED',
    'STEP_SKIPPED','REQUEST_APPROVED','REQUEST_REJECTED','REQUEST_APPLIED',
    'POOL_CHANGED','POLICY_CHANGED','WINDOW_CHANGED')),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  details     jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(details) = 'object')
);
CREATE INDEX ix_pc_audit_request_time ON app.pc_audit_event (request_id, occurred_at);

CREATE FUNCTION app.pc_audit_event_reject_mutation() RETURNS trigger LANGUAGE plpgsql AS $f$
BEGIN
  RAISE EXCEPTION 'Program change audit events are append-only';
  RETURN NULL;
END;
$f$;
CREATE TRIGGER trg_pc_audit_event_append_only
  BEFORE UPDATE OR DELETE ON app.pc_audit_event
  FOR EACH ROW EXECUTE FUNCTION app.pc_audit_event_reject_mutation();

COMMIT;
