-- ============================================================================
-- Academic Planning Workflow v2 — migrations (schema "app")
-- Run by the USER on the server, in order. The IDE agent only creates/edits this file.
-- All statements are idempotent (IF NOT EXISTS) so re-running is safe.
-- Suggested location in repo: server/db/migrations/workflow_v2/NNN_*.sql
-- ============================================================================

-- ---------------------------------------------------------------- 001 (Phase 1)
-- Flag which cycles use the new workflow. Existing cycles (incl. cycle 6) stay on v1.
ALTER TABLE app.plan_cycle ADD COLUMN IF NOT EXISTS workflow_version smallint NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS app.plan_stage_state (
  id               serial PRIMARY KEY,
  cycle_id         integer NOT NULL REFERENCES app.plan_cycle(id) ON DELETE CASCADE,
  stage_key        text    NOT NULL
    CHECK (stage_key IN ('SETUP','CROSSLIST','ALLOCATION','COURSE_REVIEW','ELECTIVES','CAPACITY','SECTIONING','FACULTY','FINAL')),
  status           text    NOT NULL DEFAULT 'NOT_STARTED'
    CHECK (status IN ('NOT_STARTED','IN_PROGRESS','COMPLETED','REOPENED')),
  data_version     integer NOT NULL DEFAULT 0,      -- bumped on every data mutation owned by this stage
  upstream_versions jsonb  NOT NULL DEFAULT '{}'::jsonb, -- {"CROSSLIST":3,...} captured at completion; stale if any upstream moved on
  started_at       timestamptz,
  started_by       integer,
  completed_at     timestamptz,
  completed_by     integer,
  reopened_at      timestamptz,
  reopened_by      integer,
  note             text,
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cycle_id, stage_key)
);

-- ---------------------------------------------------------------- 002 (Phase 1)
-- Cycle-scoped copy of negative cross-listing rules (master table app.negative_prerequisites stays untouched).
CREATE TABLE IF NOT EXISTS app.plan_cross_listing_rule (
  id               serial PRIMARY KEY,
  cycle_id         integer NOT NULL REFERENCES app.plan_cycle(id) ON DELETE CASCADE,
  batch            text    NOT NULL,
  major            text,
  minor            text,
  course_code      text    NOT NULL,
  conflict_codes   text[]  NOT NULL DEFAULT '{}',
  source           text    NOT NULL DEFAULT 'MASTER' CHECK (source IN ('MASTER','MANUAL')),
  master_rule_id   integer,                                   -- app.negative_prerequisites.id when source = MASTER
  status           text    NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','DISABLED','REMOVED')),
  note             text,
  created_by       integer,
  updated_by       integer,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_plan_xlist_scope
  ON app.plan_cross_listing_rule (cycle_id, batch, COALESCE(major,''), COALESCE(minor,''), upper(course_code));
CREATE INDEX IF NOT EXISTS ix_plan_xlist_cycle_batch ON app.plan_cross_listing_rule (cycle_id, batch) WHERE status = 'ACTIVE';

-- ---------------------------------------------------------------- 003 (Phase 1)
CREATE TABLE IF NOT EXISTS app.plan_allocation_run (
  id            serial PRIMARY KEY,
  cycle_id      integer NOT NULL REFERENCES app.plan_cycle(id) ON DELETE CASCADE,
  status        text NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED','RUNNING','SUCCEEDED','FAILED')),
  params        jsonb NOT NULL DEFAULT '{}'::jsonb,      -- scope + rules snapshot used
  stats         jsonb NOT NULL DEFAULT '{}'::jsonb,
  error         text,
  job_id        text,
  requested_by  integer,
  started_at    timestamptz,
  finished_at   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- One row per (student, annexure course). Replaces app.annexurestudentcourses for planning.
CREATE TABLE IF NOT EXISTS app.plan_allocation (
  id             bigserial PRIMARY KEY,
  cycle_id       integer NOT NULL REFERENCES app.plan_cycle(id) ON DELETE CASCADE,
  run_id         integer REFERENCES app.plan_allocation_run(id) ON DELETE SET NULL,
  student_id     text    NOT NULL,
  student_name   text,
  batch          text    NOT NULL,
  academic_year  text    NOT NULL,
  semester       text    NOT NULL,           -- as in annexure ("Sem 5", "Term 2")
  semester_norm  text    NOT NULL,           -- normalizers.normalizeSemester label, e.g. "Sem-5"
  course_code    text    NOT NULL,
  course_title   text,
  credits        text,
  annexure_id    integer NOT NULL,
  attribute      text,                       -- annexure.attribute (Core / Elective / ...)
  category       text,                       -- annexure.category  (Major / Minor / ...)
  area           text,
  department     text,
  alloc_class    text    NOT NULL CHECK (alloc_class IN ('CORE','ELECTIVE')),
  source_type    text    NOT NULL CHECK (source_type IN ('MAJOR','SECONDARY_MAJOR','MINOR','BATCH_WIDE')),
  status         text    NOT NULL CHECK (status IN
                   ('ALLOCATED','ELIGIBLE','SELECTED','FORCED','BLOCKED_NEGATIVE','REMOVED')),
  status_reason  text,
  conflict_with  text[]  NOT NULL DEFAULT '{}',
  conflict_ack   boolean NOT NULL DEFAULT false,   -- admin acknowledged a CORE/CORE conflict (row stays ALLOCATED, never removed)
  locked         boolean NOT NULL DEFAULT false,   -- true once an admin decided; re-runs must not touch it
  selection_id   bigint,
  decided_by     integer,
  decided_at     timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cycle_id, student_id, annexure_id)
);
CREATE INDEX IF NOT EXISTS ix_plan_alloc_course   ON app.plan_allocation (cycle_id, batch, semester_norm, course_code);
CREATE INDEX IF NOT EXISTS ix_plan_alloc_student  ON app.plan_allocation (cycle_id, student_id);
CREATE INDEX IF NOT EXISTS ix_plan_alloc_status   ON app.plan_allocation (cycle_id, status);

-- ---------------------------------------------------------------- 004 (Phase 1)
CREATE TABLE IF NOT EXISTS app.plan_course_decision (
  id           serial PRIMARY KEY,
  cycle_id     integer NOT NULL REFERENCES app.plan_cycle(id) ON DELETE CASCADE,
  batch        text NOT NULL,
  semester_norm text NOT NULL,
  course_code  text NOT NULL,
  decision     text NOT NULL CHECK (decision IN ('ACTIVE','DROPPED','FROZEN')),
  reason_code  text CHECK (reason_code IN ('FACULTY_DISCUSSION','LOW_ENROLMENT','CURRICULUM','NO_FACULTY','OTHER')),
  reason       text,
  decided_by   integer,
  decided_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cycle_id, batch, semester_norm, course_code)
);

-- Capacity reconciliation + projected headcount for cohorts with no student rows (incoming intake, PG).
CREATE TABLE IF NOT EXISTS app.plan_capacity_review (
  id                  serial PRIMARY KEY,
  cycle_id            integer NOT NULL REFERENCES app.plan_cycle(id) ON DELETE CASCADE,
  batch               text NOT NULL,
  semester_norm       text NOT NULL,
  course_code         text NOT NULL,
  projected_headcount integer,                         -- used only when there are no allocation rows
  projection_source   text CHECK (projection_source IN ('PRIOR_CYCLE','MANUAL')),
  reconciled          boolean NOT NULL DEFAULT false,
  reconciled_headcount integer,                        -- headcount at the moment of reconciliation (detects drift)
  note                text,
  reconciled_by       integer,
  reconciled_at       timestamptz,
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cycle_id, batch, semester_norm, course_code)
);

-- ---------------------------------------------------------------- 005 (Phase 1)
CREATE TABLE IF NOT EXISTS app.plan_elective_import (
  id            serial PRIMARY KEY,
  cycle_id      integer NOT NULL REFERENCES app.plan_cycle(id) ON DELETE CASCADE,
  source        text NOT NULL CHECK (source IN ('GOOGLE_SHEET','XLSX')),
  status        text NOT NULL DEFAULT 'STAGED' CHECK (status IN ('STAGED','COMMITTED','DISCARDED')),
  row_count     integer NOT NULL DEFAULT 0,
  summary       jsonb   NOT NULL DEFAULT '{}'::jsonb,
  created_by    integer,
  created_at    timestamptz NOT NULL DEFAULT now(),
  committed_by  integer,
  committed_at  timestamptz
);

CREATE TABLE IF NOT EXISTS app.plan_elective_selection (
  id            bigserial PRIMARY KEY,
  cycle_id      integer NOT NULL REFERENCES app.plan_cycle(id) ON DELETE CASCADE,
  import_id     integer NOT NULL REFERENCES app.plan_elective_import(id) ON DELETE CASCADE,
  student_id    text,
  batch         text,
  course_code   text,                                  -- sheet column "Elective Choosen"
  credits       numeric,
  academic_year text,
  semester      text,
  year          text,
  row_status    text NOT NULL DEFAULT 'PENDING' CHECK (row_status IN
                  ('PENDING','MATCHED','NO_STUDENT','NOT_ELIGIBLE','NEGATIVE_CONFLICT','COURSE_DROPPED','DUPLICATE','INVALID')),
  message       text,
  allocation_id bigint,
  applied       boolean NOT NULL DEFAULT false,
  raw           jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_plan_elsel_import  ON app.plan_elective_selection (import_id);
CREATE INDEX IF NOT EXISTS ix_plan_elsel_student ON app.plan_elective_selection (cycle_id, student_id);

-- ---------------------------------------------------------------- 006 (Phase 1)
-- Headcount view used by Course Review (P8), Electives (P9), Capacity (P11) and the demand hand-off (P12).
-- "Counts" = ALLOCATED + SELECTED + FORCED, distinct students, for courses not DROPPED/FROZEN.
CREATE OR REPLACE VIEW app.v_plan_course_headcount AS
SELECT a.cycle_id, a.batch, a.semester_norm, a.course_code,
       max(a.course_title)  AS course_title,
       max(a.credits)       AS credits,
       max(a.attribute)     AS attribute,
       max(a.department)    AS department,
       max(a.area)          AS area,
       max(a.alloc_class)   AS alloc_class,
       count(DISTINCT a.student_id) FILTER (WHERE a.status IN ('ALLOCATED','SELECTED','FORCED'))               AS headcount,
       count(DISTINCT a.student_id) FILTER (WHERE a.status = 'ALLOCATED')                                      AS allocated,
       count(DISTINCT a.student_id) FILTER (WHERE a.status = 'ELIGIBLE')                                       AS eligible,
       count(DISTINCT a.student_id) FILTER (WHERE a.status = 'SELECTED')                                       AS selected,
       count(DISTINCT a.student_id) FILTER (WHERE a.status = 'FORCED')                                         AS forced,
       count(DISTINCT a.student_id) FILTER (WHERE a.status = 'BLOCKED_NEGATIVE' OR (cardinality(a.conflict_with) > 0 AND NOT a.conflict_ack AND a.status <> 'REMOVED')) AS conflicts,
       count(DISTINCT a.student_id) FILTER (WHERE a.status IN ('ALLOCATED','SELECTED','FORCED') AND a.source_type = 'MAJOR')           AS major_demand,
       count(DISTINCT a.student_id) FILTER (WHERE a.status IN ('ALLOCATED','SELECTED','FORCED') AND a.source_type = 'SECONDARY_MAJOR') AS secondary_major_demand,
       count(DISTINCT a.student_id) FILTER (WHERE a.status IN ('ALLOCATED','SELECTED','FORCED') AND a.source_type = 'MINOR')           AS minor_demand
FROM app.plan_allocation a
GROUP BY a.cycle_id, a.batch, a.semester_norm, a.course_code;

-- ---------------------------------------------------------------- 007 (Phase 1)
-- Backfill stage rows for every cycle (new cycles insert them in code).
INSERT INTO app.plan_stage_state (cycle_id, stage_key)
SELECT c.id, s.k FROM app.plan_cycle c
CROSS JOIN (VALUES ('SETUP'),('CROSSLIST'),('ALLOCATION'),('COURSE_REVIEW'),('ELECTIVES'),
                   ('CAPACITY'),('SECTIONING'),('FACULTY'),('FINAL')) AS s(k)
ON CONFLICT (cycle_id, stage_key) DO NOTHING;

-- ---------------------------------------------------------------- VERIFY (user runs after migration)
-- SELECT count(*) FROM app.plan_stage_state;                     -- = 9 x number of cycles
-- SELECT table_name FROM information_schema.tables WHERE table_schema='app' AND table_name LIKE 'plan_%' ORDER BY 1;
-- SELECT workflow_version, count(*) FROM app.plan_cycle GROUP BY 1;  -- all 1 until a v2 cycle is created
