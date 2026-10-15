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
