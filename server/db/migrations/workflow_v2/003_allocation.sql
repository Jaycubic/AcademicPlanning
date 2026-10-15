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
