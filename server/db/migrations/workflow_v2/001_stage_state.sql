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
