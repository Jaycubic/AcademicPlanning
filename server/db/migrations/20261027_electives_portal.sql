-- Course Electives schema v1.
-- Additive only: does not modify planning source tables or install extensions.
-- Execute as a separate deployment step after taking a verified database backup.
-- No automatic migration should run at service startup.

BEGIN;

SELECT pg_advisory_xact_lock(hashtext('academicplanning:electives-portal:schema-v1'));

DO $preflight$
BEGIN
  IF to_regnamespace('app') IS NULL THEN
    RAISE EXCEPTION 'Required schema app does not exist';
  END IF;

  IF to_regclass('app.plan_cycle') IS NULL THEN
    RAISE EXCEPTION 'Required source table app.plan_cycle does not exist';
  END IF;

  IF to_regprocedure('gen_random_uuid()') IS NULL THEN
    RAISE EXCEPTION 'PostgreSQL gen_random_uuid() is required; do not enable an extension for this migration';
  END IF;
END;
$preflight$;

CREATE TABLE app.elective_portal_cycle (
  id                    uuid PRIMARY KEY,
  planning_cycle_id     integer NOT NULL
    REFERENCES app.plan_cycle(id) ON DELETE RESTRICT,
  academic_year         text NOT NULL CHECK (btrim(academic_year) <> ''),
  semester_norm         text NOT NULL CHECK (btrim(semester_norm) <> ''),
  batch                 text NOT NULL CHECK (btrim(batch) <> ''),
  program_level         text NOT NULL CHECK (program_level IN ('UG', 'BDES', 'PG', 'MSC')),
  department            text,
  display_title         text NOT NULL CHECK (btrim(display_title) <> ''),
  status                text NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT', 'PUBLISHED', 'OPEN', 'PAUSED', 'CLOSED', 'ARCHIVED')),
  opens_at              timestamptz NOT NULL,
  closes_at             timestamptz NOT NULL,
  display_timezone      text NOT NULL DEFAULT 'Asia/Kolkata'
    CHECK (btrim(display_timezone) <> ''),
  candidate_version     integer NOT NULL DEFAULT 1 CHECK (candidate_version > 0),
  policy_version        integer NOT NULL DEFAULT 1 CHECK (policy_version > 0),
  published_at          timestamptz,
  published_by          integer,
  created_by            integer,
  updated_by            integer,
  row_version           integer NOT NULL DEFAULT 1 CHECK (row_version > 0),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, program_level),
  UNIQUE (id, planning_cycle_id),
  CHECK (closes_at > opens_at),
  CHECK (department IS NULL OR btrim(department) <> '')
);

COMMENT ON TABLE app.elective_portal_cycle IS
  'Administrator-controlled elective cycle scope and publication window. OPEN eligibility is additionally checked against opens_at/closes_at.';
COMMENT ON COLUMN app.elective_portal_cycle.department IS
  'Optional exact department scope from planning data; do not substitute area.';
COMMENT ON COLUMN app.elective_portal_cycle.program_level IS
  'Policy scope; UG, BDES, PG and MSC cycle policies remain independently configurable.';
COMMENT ON COLUMN app.elective_portal_cycle.candidate_version IS
  'Version of the immutable candidate snapshot associated with this cycle.';
COMMENT ON COLUMN app.elective_portal_cycle.policy_version IS
  'Current policy revision; policy changes must create a new policy row and audit event.';

CREATE UNIQUE INDEX uq_elective_portal_cycle_active_scope
  ON app.elective_portal_cycle (
    planning_cycle_id,
    semester_norm,
    batch,
    program_level,
    COALESCE(department, '')
  )
  WHERE status IN ('PUBLISHED', 'OPEN', 'PAUSED');

CREATE INDEX ix_elective_portal_cycle_window
  ON app.elective_portal_cycle (status, opens_at, closes_at);

CREATE TABLE app.elective_portal_policy (
  id                          uuid PRIMARY KEY,
  cycle_id                 uuid NOT NULL,
  version                     integer NOT NULL CHECK (version > 0),
  schema_version              integer NOT NULL DEFAULT 1 CHECK (schema_version > 0),
  program_level               text NOT NULL CHECK (program_level IN ('UG', 'BDES', 'PG', 'MSC')),
  status                      text NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT', 'PUBLISHED')),
  minimum_target_credits      numeric(7, 2) NOT NULL DEFAULT 18.00
    CHECK (minimum_target_credits >= 0),
  handbook_minimum_credits    numeric(7, 2)
    CHECK (handbook_minimum_credits IS NULL OR handbook_minimum_credits >= 0),
  maximum_term_credits        numeric(7, 2)
    CHECK (maximum_term_credits IS NULL OR maximum_term_credits >= 0),
  maximum_elective_count      integer
    CHECK (maximum_elective_count IS NULL OR maximum_elective_count >= 0),
  credit_basis_statuses      text[] NOT NULL DEFAULT ARRAY[]::text[],
  group_rules                 jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(group_rules) = 'object'),
  prerequisite_mode          text NOT NULL DEFAULT 'DEFER'
    CHECK (prerequisite_mode IN ('BLOCK', 'WARN', 'DEFER')),
  timetable_conflict_mode    text NOT NULL DEFAULT 'DEFER'
    CHECK (timetable_conflict_mode IN ('BLOCK', 'WARN', 'DEFER')),
  financial_hold_mode        text NOT NULL DEFAULT 'DEFER'
    CHECK (financial_hold_mode IN ('BLOCK', 'WARN', 'DEFER')),
  advisor_approval_required  boolean NOT NULL DEFAULT false,
  policy_document            jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(policy_document) = 'object'),
  handbook_provenance        text,
  change_reason              text,
  created_by                 integer,
  created_at                 timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cycle_id, version),
  FOREIGN KEY (cycle_id, program_level)
    REFERENCES app.elective_portal_cycle(id, program_level) ON DELETE RESTRICT,
  CHECK (credit_basis_statuses <@ ARRAY[
    'ALLOCATED', 'ELIGIBLE', 'SELECTED', 'FORCED', 'BLOCKED_NEGATIVE', 'REMOVED'
  ]::text[])
);

COMMENT ON TABLE app.elective_portal_policy IS
  'Versioned, server-validated cycle policy. Initial owner default is 18 target credits per term for each program level; this is not asserted as a universal handbook rule.';
COMMENT ON COLUMN app.elective_portal_policy.credit_basis_statuses IS
  'Explicit plan_allocation statuses included in the existing-credit baseline; empty means no status is implicitly included.';
COMMENT ON COLUMN app.elective_portal_policy.group_rules IS
  'Admin-configured elective group/count requirements; schema validation is performed by the service.';
COMMENT ON COLUMN app.elective_portal_policy.policy_document IS
  'Versioned policy extensions validated by the Rust service against the policy schema version.';

CREATE INDEX ix_elective_portal_policy_cycle_status
  ON app.elective_portal_policy (cycle_id, status, version DESC);

CREATE FUNCTION app.elective_portal_reject_published_policy_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
BEGIN
  IF OLD.status = 'PUBLISHED' THEN
    RAISE EXCEPTION 'Published elective portal policies are immutable; create a new version';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  RETURN NEW;
END;
$function$;

CREATE TRIGGER trg_elective_portal_policy_immutable
  BEFORE UPDATE OR DELETE ON app.elective_portal_policy
  FOR EACH ROW
  EXECUTE FUNCTION app.elective_portal_reject_published_policy_mutation();

CREATE TABLE app.elective_portal_candidate_snapshot (
  id                    uuid PRIMARY KEY,
  cycle_id           uuid NOT NULL,
  candidate_version     integer NOT NULL CHECK (candidate_version > 0),
  source_cycle_id       integer NOT NULL,
  batch                 text NOT NULL CHECK (btrim(batch) <> ''),
  semester_norm         text NOT NULL CHECK (btrim(semester_norm) <> ''),
  course_code           text NOT NULL CHECK (btrim(course_code) <> ''),
  course_title          text,
  credits               numeric(7, 2) NOT NULL CHECK (credits >= 0),
  department            text,
  attribute             text,
  category              text,
  candidate_tags        jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(candidate_tags) = 'array'),
  source_metadata       jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(source_metadata) = 'object'),
  created_at            timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (cycle_id, source_cycle_id)
    REFERENCES app.elective_portal_cycle(id, planning_cycle_id) ON DELETE RESTRICT,
  UNIQUE (id, cycle_id, candidate_version),
  CHECK (department IS NULL OR btrim(department) <> '')
);

COMMENT ON TABLE app.elective_portal_candidate_snapshot IS
  'Immutable, non-personal course metadata snapshot. Student-specific ELIGIBLE allocation and current explicit ACTIVE decision are rechecked live at read and commit.';
COMMENT ON COLUMN app.elective_portal_candidate_snapshot.candidate_tags IS
  'Snapshot of source elective tags/groups. Student-specific source_type eligibility remains in plan_allocation.';

CREATE UNIQUE INDEX uq_elective_portal_candidate_scope
  ON app.elective_portal_candidate_snapshot (
    cycle_id, candidate_version, batch, semester_norm, course_code,
    COALESCE(department, '')
  );

CREATE TABLE app.elective_portal_course_resolution (
  id                    uuid PRIMARY KEY,
  planning_cycle_id     integer NOT NULL
    REFERENCES app.plan_cycle(id) ON DELETE RESTRICT,
  batch                 text NOT NULL CHECK (btrim(batch) <> ''),
  semester_norm         text NOT NULL CHECK (btrim(semester_norm) <> ''),
  course_code           text NOT NULL CHECK (btrim(course_code) <> ''),
  issue_code            text NOT NULL CHECK (issue_code IN ('MISSING_COURSE_DECISION')),
  status                text NOT NULL DEFAULT 'OPEN'
    CHECK (status IN ('OPEN', 'RESOLVED', 'DISMISSED')),
  first_seen_at         timestamptz NOT NULL DEFAULT now(),
  last_seen_at          timestamptz NOT NULL DEFAULT now(),
  resolved_at           timestamptz,
  resolved_by           integer,
  resolution_note       text,
  UNIQUE (planning_cycle_id, batch, semester_norm, course_code, issue_code)
);

COMMENT ON TABLE app.elective_portal_course_resolution IS
  'Durable administrator-resolution queue for scoped planning issues such as missing explicit ACTIVE course decisions.';

CREATE INDEX ix_elective_portal_course_resolution_open
  ON app.elective_portal_course_resolution (last_seen_at DESC, planning_cycle_id)
  WHERE status = 'OPEN';

CREATE TABLE app.elective_portal_student_submission (
  id                          uuid PRIMARY KEY,
  cycle_id                 uuid NOT NULL
    REFERENCES app.elective_portal_cycle(id) ON DELETE RESTRICT,
  student_id                  text NOT NULL CHECK (btrim(student_id) <> ''),
  state                       text NOT NULL DEFAULT 'DRAFT'
    CHECK (state IN (
      'DRAFT', 'SUBMITTED', 'PENDING_ADVISOR_APPROVAL', 'APPROVED',
      'REJECTED', 'REOPENED', 'INVALIDATED', 'CANCELLED'
    )),
  revision                    integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  current_policy_version      integer NOT NULL CHECK (current_policy_version > 0),
  current_candidate_version   integer NOT NULL CHECK (current_candidate_version > 0),
  computed_credit_totals      jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(computed_credit_totals) = 'object'),
  submitted_at                timestamptz,
  submitted_by                text,
  approved_at                 timestamptz,
  approved_by                 integer,
  reopened_at                 timestamptz,
  reopened_by                 integer,
  invalidated_at              timestamptz,
  row_version                 integer NOT NULL DEFAULT 1 CHECK (row_version > 0),
  created_at                  timestamptz NOT NULL DEFAULT now(),
  updated_at                  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cycle_id, student_id),
  UNIQUE (id, cycle_id),
  CHECK (submitted_by IS NULL OR btrim(submitted_by) <> '')
);

COMMENT ON TABLE app.elective_portal_student_submission IS
  'Current per-cycle student state. student_id is canonical text from MySQL studentdata; no cross-database identity FK is created.';
COMMENT ON COLUMN app.elective_portal_student_submission.revision IS
  'Current selection revision; every complete draft/submit replacement increments it transactionally.';

CREATE INDEX ix_elective_portal_submission_cycle_state
  ON app.elective_portal_student_submission (cycle_id, state, updated_at DESC);

CREATE INDEX ix_elective_portal_submission_student
  ON app.elective_portal_student_submission (student_id, updated_at DESC);

CREATE TABLE app.elective_portal_submission_item (
  id                    uuid PRIMARY KEY,
  submission_id         uuid NOT NULL,
  cycle_id           uuid NOT NULL,
  candidate_snapshot_id uuid NOT NULL,
  revision              integer NOT NULL CHECK (revision > 0),
  candidate_version     integer NOT NULL CHECK (candidate_version > 0),
  source_allocation_id  bigint NOT NULL,
  batch                 text NOT NULL CHECK (btrim(batch) <> ''),
  semester_norm         text NOT NULL CHECK (btrim(semester_norm) <> ''),
  course_code           text NOT NULL CHECK (btrim(course_code) <> ''),
  course_title          text,
  credits               numeric(7, 2) NOT NULL CHECK (credits >= 0),
  department            text,
  category              text,
  source_type           text NOT NULL
    CHECK (source_type IN ('MAJOR', 'SECONDARY_MAJOR', 'MINOR', 'BATCH_WIDE')),
  selected_at           timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (submission_id, cycle_id)
    REFERENCES app.elective_portal_student_submission(id, cycle_id) ON DELETE RESTRICT,
  FOREIGN KEY (candidate_snapshot_id, cycle_id, candidate_version)
    REFERENCES app.elective_portal_candidate_snapshot(id, cycle_id, candidate_version)
    ON DELETE RESTRICT,
  CHECK (department IS NULL OR btrim(department) <> '')
);

COMMENT ON TABLE app.elective_portal_submission_item IS
  'Append-only item snapshot for a submission revision. source_allocation_id references the planning row by value only so historical items survive planning changes.';

CREATE UNIQUE INDEX uq_elective_portal_submission_item_course
  ON app.elective_portal_submission_item (
    submission_id, revision, semester_norm, lower(btrim(course_code))
  );

CREATE INDEX ix_elective_portal_submission_item_course
  ON app.elective_portal_submission_item (batch, semester_norm, course_code, selected_at DESC);

CREATE FUNCTION app.elective_portal_invalidate_dropped_course()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
DECLARE
  affected record;
  locked_selection boolean;
BEGIN
  IF NEW.decision <> 'DROPPED'
     OR (TG_OP = 'UPDATE' AND OLD.decision = 'DROPPED') THEN
    RETURN NEW;
  END IF;

  FOR affected IN
    SELECT DISTINCT
      submission.id AS submission_id,
      submission.cycle_id AS portal_cycle_id,
      submission.student_id,
      item.source_allocation_id,
      portal_cycle.academic_year
    FROM app.plan_allocation AS allocation
    JOIN app.elective_portal_cycle AS portal_cycle
      ON portal_cycle.planning_cycle_id = allocation.cycle_id
     AND portal_cycle.batch = allocation.batch
     AND portal_cycle.semester_norm = allocation.semester_norm
     AND portal_cycle.academic_year = allocation.academic_year
     AND (portal_cycle.department IS NULL OR portal_cycle.department = allocation.department)
    JOIN app.elective_portal_student_submission AS submission
      ON submission.cycle_id = portal_cycle.id
     AND submission.student_id = allocation.student_id
    JOIN app.elective_portal_submission_item AS item
      ON item.submission_id = submission.id
     AND item.revision = submission.revision
     AND item.source_allocation_id = allocation.id
    WHERE allocation.cycle_id = NEW.cycle_id
      AND allocation.batch = NEW.batch
      AND allocation.semester_norm = NEW.semester_norm
      AND allocation.academic_year = portal_cycle.academic_year
      AND upper(btrim(allocation.course_code)) = upper(btrim(NEW.course_code))
      AND submission.state IN ('DRAFT', 'REOPENED', 'SUBMITTED')
  LOOP
    UPDATE app.plan_allocation
    SET status = 'REMOVED',
        status_reason = 'ELECTIVE_PORTAL_COURSE_DROPPED',
        selection_id = NULL,
        updated_at = now()
    WHERE id = affected.source_allocation_id
      AND status = 'SELECTED'
      AND locked = false;

    IF NOT FOUND THEN
      SELECT locked INTO locked_selection
      FROM app.plan_allocation
      WHERE id = affected.source_allocation_id AND status = 'SELECTED';
      IF FOUND AND locked_selection THEN
        RAISE EXCEPTION 'Cannot drop a course while its portal selection is locked'
          USING ERRCODE = '23514';
      END IF;
    END IF;

    UPDATE app.elective_portal_student_submission
    SET state = 'INVALIDATED',
        invalidated_at = now(),
        updated_at = now(),
        row_version = row_version + 1
    WHERE id = affected.submission_id
      AND state IN ('DRAFT', 'REOPENED', 'SUBMITTED');

    INSERT INTO app.elective_portal_audit_event
      (id, actor_type, actor_key, action, target_type, target_id, cycle_id, metadata)
    VALUES (
      gen_random_uuid(),
      'SYSTEM',
      NULL,
      'COURSE_DROPPED',
      'SUBMISSION',
      affected.submission_id::text,
      affected.portal_cycle_id,
      jsonb_build_object(
        'courseCode', NEW.course_code,
        'sourceAllocationId', affected.source_allocation_id,
        'academicYear', affected.academic_year,
        'selectionInvalidated', true
      )
    );
  END LOOP;

  RETURN NEW;
END;
$function$;

CREATE TRIGGER trg_elective_portal_course_drop
  AFTER INSERT OR UPDATE OF decision ON app.plan_course_decision
  FOR EACH ROW
  EXECUTE FUNCTION app.elective_portal_invalidate_dropped_course();

CREATE TABLE app.elective_portal_rate_limit (
  bucket_hash       bytea NOT NULL CHECK (octet_length(bucket_hash) = 32),
  window_start      timestamptz NOT NULL,
  request_count     integer NOT NULL CHECK (request_count > 0),
  expires_at        timestamptz NOT NULL,
  PRIMARY KEY (bucket_hash, window_start),
  CHECK (expires_at > window_start)
);

COMMENT ON TABLE app.elective_portal_rate_limit IS
  'Shared fixed-window OTP abuse counters keyed by keyed hashes, never raw student identifiers or IP addresses.';

CREATE INDEX ix_elective_portal_rate_limit_expiry
  ON app.elective_portal_rate_limit (expires_at);

CREATE TABLE app.elective_portal_auth_challenge (
  id                    uuid PRIMARY KEY,
  student_id            text NOT NULL CHECK (btrim(student_id) <> ''),
  purpose               text NOT NULL DEFAULT 'STUDENT_LOGIN'
    CHECK (purpose IN ('STUDENT_LOGIN')),
  otp_hmac              bytea NOT NULL CHECK (octet_length(otp_hmac) = 32),
  state                 text NOT NULL DEFAULT 'PENDING'
    CHECK (state IN ('PENDING', 'CONSUMED', 'LOCKED', 'EXPIRED', 'SUPERSEDED')),
  attempt_count         smallint NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  max_attempts          smallint NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
  created_at            timestamptz NOT NULL DEFAULT now(),
  expires_at            timestamptz NOT NULL,
  sent_at               timestamptz,
  resend_after          timestamptz,
  consumed_at           timestamptz,
  locked_at             timestamptz,
  abuse_metadata        jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(abuse_metadata) = 'object'),
  CHECK (expires_at > created_at),
  CHECK (attempt_count <= max_attempts)
);

COMMENT ON TABLE app.elective_portal_auth_challenge IS
  'Short-lived OTP challenge; stores only a keyed HMAC, never a plaintext verification code or full email address.';

CREATE INDEX ix_elective_portal_auth_challenge_lookup
  ON app.elective_portal_auth_challenge (student_id, purpose, state, expires_at DESC);

CREATE UNIQUE INDEX uq_elective_portal_auth_challenge_pending
  ON app.elective_portal_auth_challenge (student_id, purpose)
  WHERE state = 'PENDING';

CREATE TABLE app.elective_portal_session (
  id                    uuid PRIMARY KEY,
  token_hash            bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
  student_id            text NOT NULL CHECK (btrim(student_id) <> ''),
  session_version       integer NOT NULL DEFAULT 1 CHECK (session_version > 0),
  created_at            timestamptz NOT NULL DEFAULT now(),
  last_seen_at          timestamptz NOT NULL DEFAULT now(),
  expires_at            timestamptz NOT NULL,
  revoked_at            timestamptz,
  security_metadata     jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(security_metadata) = 'object'),
  CHECK (expires_at > created_at)
);

COMMENT ON TABLE app.elective_portal_session IS
  'Opaque student session storage; only the token hash is persisted, never the browser cookie token.';

CREATE INDEX ix_elective_portal_session_active_student
  ON app.elective_portal_session (student_id, expires_at DESC)
  WHERE revoked_at IS NULL;

CREATE TABLE app.elective_portal_email_outbox (
  id                    uuid PRIMARY KEY,
  deduplication_key     text NOT NULL UNIQUE CHECK (btrim(deduplication_key) <> ''),
  recipient_ciphertext  bytea NOT NULL,
  payload_ciphertext    bytea NOT NULL,
  encryption_key_id    text NOT NULL CHECK (btrim(encryption_key_id) <> ''),
  template_code         text NOT NULL CHECK (btrim(template_code) <> ''),
  status                text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'SENDING', 'SENT', 'RETRY', 'DEAD')),
  attempts              smallint NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  available_at          timestamptz NOT NULL DEFAULT now(),
  claimed_at            timestamptz,
  lease_expires_at      timestamptz,
  last_error_code       text,
  created_at            timestamptz NOT NULL DEFAULT now(),
  sent_at               timestamptz,
  CHECK (
    (status = 'SENDING' AND claimed_at IS NOT NULL AND lease_expires_at IS NOT NULL)
    OR status <> 'SENDING'
  )
);

COMMENT ON TABLE app.elective_portal_email_outbox IS
  'Bounded asynchronous mail work; recipient and content are encrypted, and error fields must contain safe codes only.';

CREATE INDEX ix_elective_portal_email_outbox_poll
  ON app.elective_portal_email_outbox (available_at, created_at)
  WHERE status IN ('PENDING', 'RETRY');

CREATE INDEX ix_elective_portal_email_outbox_lease
  ON app.elective_portal_email_outbox (lease_expires_at)
  WHERE status = 'SENDING';

CREATE TABLE app.elective_portal_idempotency (
  id                    uuid PRIMARY KEY,
  scope                 text NOT NULL CHECK (btrim(scope) <> ''),
  actor_type            text NOT NULL CHECK (actor_type IN ('STUDENT', 'ADMIN', 'SYSTEM')),
  actor_key             text NOT NULL CHECK (btrim(actor_key) <> ''),
  idempotency_key       text NOT NULL CHECK (btrim(idempotency_key) <> ''),
  request_hash          bytea NOT NULL CHECK (octet_length(request_hash) = 32),
  state                 text NOT NULL DEFAULT 'IN_PROGRESS'
    CHECK (state IN ('IN_PROGRESS', 'COMPLETED')),
  response_reference    uuid,
  response_payload      jsonb,
  created_at            timestamptz NOT NULL DEFAULT now(),
  expires_at            timestamptz NOT NULL,
  UNIQUE (scope, actor_type, actor_key, idempotency_key),
  CHECK (expires_at > created_at),
  CHECK (
    (state = 'COMPLETED' AND response_payload IS NOT NULL)
    OR state = 'IN_PROGRESS'
  )
);

COMMENT ON TABLE app.elective_portal_idempotency IS
  'Actor-scoped request deduplication. Reused key with a different SHA-256 request hash must be rejected by the service.';

CREATE INDEX ix_elective_portal_idempotency_expiry
  ON app.elective_portal_idempotency (expires_at);

CREATE TABLE app.elective_portal_audit_event (
  id                    uuid PRIMARY KEY,
  occurred_at           timestamptz NOT NULL DEFAULT now(),
  actor_type            text NOT NULL CHECK (actor_type IN ('STUDENT', 'ADMIN', 'SYSTEM')),
  actor_key             text,
  action                text NOT NULL CHECK (btrim(action) <> ''),
  target_type           text NOT NULL CHECK (btrim(target_type) <> ''),
  target_id             text NOT NULL CHECK (btrim(target_id) <> ''),
  cycle_id           uuid
    REFERENCES app.elective_portal_cycle(id) ON DELETE RESTRICT,
  reason                text,
  request_id            text,
  metadata              jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(metadata) = 'object'),
  CHECK (actor_key IS NULL OR btrim(actor_key) <> '')
);

COMMENT ON TABLE app.elective_portal_audit_event IS
  'Append-only audit history. Never include OTPs, raw session tokens, full verification URLs, raw auth headers, or unredacted email addresses.';

CREATE INDEX ix_elective_portal_audit_target
  ON app.elective_portal_audit_event (target_type, target_id, occurred_at DESC);

CREATE INDEX ix_elective_portal_audit_cycle
  ON app.elective_portal_audit_event (cycle_id, occurred_at DESC);

CREATE INDEX ix_elective_portal_audit_actor
  ON app.elective_portal_audit_event (actor_type, actor_key, occurred_at DESC);

CREATE FUNCTION app.elective_portal_reject_audit_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
BEGIN
  RAISE EXCEPTION 'Elective portal audit events are append-only';
  RETURN NULL;
END;
$function$;

CREATE TRIGGER trg_elective_portal_audit_immutable
  BEFORE UPDATE OR DELETE ON app.elective_portal_audit_event
  FOR EACH ROW
  EXECUTE FUNCTION app.elective_portal_reject_audit_mutation();

CREATE FUNCTION app.elective_portal_reject_snapshot_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
BEGIN
  RAISE EXCEPTION 'Elective portal candidate snapshots are immutable; insert a new version';
  RETURN NULL;
END;
$function$;

CREATE TRIGGER trg_elective_portal_candidate_snapshot_immutable
  BEFORE UPDATE OR DELETE ON app.elective_portal_candidate_snapshot
  FOR EACH ROW
  EXECUTE FUNCTION app.elective_portal_reject_snapshot_mutation();

CREATE FUNCTION app.elective_portal_reject_submission_item_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
BEGIN
  RAISE EXCEPTION 'Elective portal submission items are immutable; insert a new revision';
  RETURN NULL;
END;
$function$;

CREATE TRIGGER trg_elective_portal_submission_item_immutable
  BEFORE UPDATE OR DELETE ON app.elective_portal_submission_item
  FOR EACH ROW
  EXECUTE FUNCTION app.elective_portal_reject_submission_item_mutation();

COMMIT;
