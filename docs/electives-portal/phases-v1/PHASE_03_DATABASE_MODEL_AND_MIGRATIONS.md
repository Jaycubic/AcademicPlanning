# PHASE 03 — PostgreSQL Data Model, Constraints and Migrations

**Goal:** add an auditable elective-portal data model to the existing PostgreSQL `app` schema without copying the whole academic planning model or altering existing source records.

## 1. Principles

- Use the same PostgreSQL database as AcademicPlanning; use `sqlx` with parameterized queries from Rust.
- The planning tables are source-of-truth inputs. The new tables store portal configuration, authentication challenges/sessions, submissions, chosen options, idempotency and audit records.
- All migrations are additive and versioned. No `DROP`, destructive alteration, table rewrite or implicit startup migration.
- Run migrations as a separate deploy step under a lock; test fresh-install and existing-database upgrade. Take a verified backup before staging/production migration.
- Use stable IDs and database constraints for correctness. Never rely on process-local maps or frontend checks to stop duplicates/overbooking.
- Use text student IDs and course codes; avoid converting IDs to integers.

## 2. Proposed tables (final names may follow the existing migration naming convention)

### `app.elective_portal_campaign`

Fields: UUID primary key, `planning_cycle_id` FK to `app.plan_cycle`, `academic_year`, `semester_norm`, display title, status (`DRAFT`, `PUBLISHED`, `OPEN`, `PAUSED`, `CLOSED`, `ARCHIVED`), selection mode (`PREFERENCE_COLLECTION`, `SEAT_CAPPED_SELECTION`), `opens_at`, `closes_at`, timezone display setting (default `Asia/Kolkata`), candidate/source version, policy version, published timestamp/actor, created/updated actor and timestamps, optimistic `row_version`.

Constraints: close after open; valid status/mode; no duplicate active campaign for the same intended planning scope unless an explicitly versioned replacement campaign is created. Use a documented unique key based on planning cycle, semester, scope/version.

### `app.elective_portal_policy`

Versioned policy record per campaign/scope. Store the schema version and validated JSONB policy document or normalized group rows; use one source of truth and test its schema. It must describe:

- target minimum credits (e.g. 18 only where explicitly configured), applicable handbook minimum and max-load values;
- group mapping from current elective tags/source types to selection groups;
- min/max courses and/or credits per group;
- max total electives, minimum elective credits if distinct from total target, and double-count rules where supported by source data;
- treatment of missing prerequisite/schedule/capacity/financial inputs (`BLOCK`, `WARN`, `DEFER`);
- advisor approval requirement and selection mode;
- revision window/late exception policy;
- policy effective cohort, degree, semester and handbook/version provenance.

The Rust service validates policy JSON against an explicit versioned schema on create/update/publish. Invalid policies cannot be published. Admin policy changes are audited and versioned.

### `app.elective_portal_candidate_snapshot` (or equivalent immutable published snapshot)

Store a published catalog snapshot per campaign/scope so a submission can be tied to the exact options visible at decision time. Include source cycle/version, batch/program/semester scope, course code, title, parsed credits, tag/group, course option key/source allocation reference where safe, snapshot version, eligibility flags and source provenance. Do not put personal student data in this shared catalog snapshot.

The snapshot does **not** override live course drops. At render and submit, join/check the current `plan_course_decision` and allocation state; if the course has since been dropped/removed/blocked, suppress it and invalidate an existing choice as appropriate.

### `app.elective_portal_student_submission`

One row per campaign and student: UUID, campaign ID, student ID text, state (`DRAFT`, `SUBMITTED`, `PENDING_ADVISOR_APPROVAL`, `APPROVED`, `REJECTED`, `REOPENED`, `INVALIDATED`, `CANCELLED`), revision integer, computed credit totals by policy version, policy/candidate snapshot version, submitted/approved/reopened timestamps and actors, row version, created/updated timestamps.

Constraint: unique `(campaign_id, student_id)`. This row is the row-lock/optimistic-version anchor for each student's selection set.

### `app.elective_portal_submission_item`

Child rows: submission ID, course code, campaign semester, group/tag, credit value snapshot, candidate snapshot version, source allocation reference where safe, selected time, state and audit metadata. Enforce a unique selection key so the same course cannot be selected twice within a submission. If one course can legitimately satisfy multiple group labels, model that explicitly; do not permit duplicate credit counting by inserting it twice.

All item changes and revision increment happen in one transaction with the parent submission. A client must never be able to submit arbitrary `credits`, `group`, `batch`, eligibility or `student_id` and have Rust trust it; the server rehydrates these values from the source tables/snapshot.

### `app.elective_portal_auth_challenge`

UUID, student ID text, purpose, OTP HMAC/hash, created/expires timestamp, attempt count/max, state (`PENDING`, `CONSUMED`, `LOCKED`, `EXPIRED`, `SUPERSEDED`), sent/resend timestamps and minimal abuse metadata. Store neither plaintext OTP nor complete email address in log fields. If asynchronous email delivery requires the code, store a short-lived authenticated-encrypted mail payload in the outbox and erase it after delivery/expiry.

### `app.elective_portal_session`

Store session identifier hash, student ID, campaign scope if needed, created/last-seen/expires/revoked timestamps, session version and limited security metadata. Use cryptographically random opaque session tokens; the browser sees the raw token only as a secure cookie, while PostgreSQL stores a hash. Sessions can be revoked on logout or student-status change.

### `app.elective_portal_email_outbox`

UUID, recipient reference or encrypted recipient, template code, encrypted time-limited payload, status (`PENDING`, `SENDING`, `SENT`, `RETRY`, `DEAD`), attempts, `available_at`, lease/claim timestamps, last safe error code, created/sent timestamps. Bound retries and queue size. Do not log OTP or full email address. If the project chooses a provider with a durable external queue instead, preserve idempotent send semantics.

### `app.elective_portal_idempotency`

Scope/actor, idempotency key, request hash, response reference/state, created/expiry timestamps. Unique key `(scope, actor_id_or_student_id, idempotency_key)`. Repeating the same key + same request returns the same outcome; same key + different payload returns `409 IDEMPOTENCY_KEY_REUSED`.

### `app.elective_portal_audit_event`

Append-only event table for campaign/policy publish/pause/close, option drop invalidation, admin override, submission/revision, advisor approval and other state transitions. Record actor, action, timestamp, target IDs, reason, request ID and redacted metadata. Never log OTPs, session tokens, full verification URLs or raw auth headers.

### Optional `app.elective_portal_capacity`

Only if `SEAT_CAPPED_SELECTION` is supported. Track the seat limit and reserved/confirmed counts for the precise course offering/scope. Update capacity using atomic conditional SQL/row locks in the same transaction as the student's selection. Do not derive seat count from a frontend count or eventually consistent cache.

## 3. Relationship to current planning source

Use these supplied source tables/views, after Phase 1 validates status semantics:

- `app.plan_cycle` for the authorized academic cycle;
- `app.plan_allocation` for student-specific elective-tagged candidates and current credits/status;
- `app.plan_course_decision` for active/dropped/frozen course-level decision;
- `app.v_plan_course_headcount` only for reporting if appropriate; do not infer student-specific eligibility from its aggregate alone;
- `app.student_master` for student ID/email/enrolment status;
- `app.studentsmajorminor` for course-group/major/minor data where records are consistent.

Do not use the legacy planning import-selection table `app.plan_elective_selection` as the new portal's authoritative student submission store without reviewing its semantics: it is currently an import/staging workflow with `import_id`, `row_status` and `applied`, not a complete student-authenticated portal lifecycle.

## 4. Indexes and constraints

At minimum, evaluate indexes for:

- campaign open/published lookup by status + window;
- candidate snapshot by campaign + scope + semester + course code;
- plan allocation lookup by cycle + student + `alloc_class` + status and by course-scope;
- course decision unique scope already exists on `(cycle_id, batch, semester_norm, course_code)`;
- submission unique `(campaign_id, student_id)` and submission items unique by submission/course/scope;
- auth challenge lookup by student/purpose/state/expiry and outbox poll by status/`available_at`/created time;
- idempotency unique keys and audit event pagination.

Use `EXPLAIN (ANALYZE, BUFFERS)` against staged synthetic-scale data. Avoid adding speculative indexes to heavily written tables; measure write overhead and query plans.

## 5. Migration/test requirements

- Migrations use `IF NOT EXISTS` only where it is safe; verify existing object definitions match expected columns/constraints rather than masking incompatible schemas.
- Test two paths: clean database install and upgrade from current schema. Include backfill of any snapshot/state needed, with a rollback/restore procedure.
- Validate no unexpected `CASCADE` can delete planning source records. Portal campaign deletion should normally archive/soft-delete, not erase submissions/audit.
- Data retention/cleanup job must delete expired OTP/encrypted payloads and old idempotency data while preserving selection/audit data according to university retention policy.
- Use database timestamps in UTC; UI formats in Asia/Kolkata.

## Acceptance gate

- [ ] Migration scripts pass against fresh and current staging schemas.
- [ ] Uniqueness/foreign-key/check constraints are tested.
- [ ] The option read model excludes dropped/removed/blocking statuses.
- [ ] `app.plan_allocation` source remains read-only for portal selection; only new portal tables are written by the new feature unless a separate approved synchronization is specified.
- [ ] No migration or index is deployed to production until a backup and rollback rehearsal succeed.
