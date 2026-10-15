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
