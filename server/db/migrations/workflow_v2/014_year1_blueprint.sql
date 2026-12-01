-- ---------------------------------------------------------------- 014
-- Year-1 allocation blueprint: the first-year allocation map (per batch family: UGLE, BDES, PGB, PGC, MSC, PGPEI, PHD)
-- kept once and copied forward to each new first-year batch until its own Annexure is loaded.
-- Rows are captured automatically from the real Annexure of every first-year batch each time allocation runs
-- (see service/planning/allocation/year1Blueprint.js). Run manually - never auto-run at service startup.
BEGIN;

CREATE TABLE IF NOT EXISTS app.plan_year1_blueprint (
  id                    bigserial PRIMARY KEY,
  family                text        NOT NULL,           -- 'UGLE', 'BDES', 'PGB', ...
  source_academic_year  text        NOT NULL,           -- e.g. '2026-27' (the AY the map was captured from)
  source_batch          text        NOT NULL,           -- e.g. 'UGLE2026'
  semester              text,
  course_code           text        NOT NULL,
  course_title          text,
  credits               text,
  capacity              integer,
  year                  text,
  attribute             text,
  category              text,
  short_name            text,
  department            text,
  area                  text,
  course_type           text,
  sessions              integer,
  code                  text,
  created_at            timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_plan_year1_blueprint_family_ay
  ON app.plan_year1_blueprint (family, source_academic_year);

COMMENT ON TABLE app.plan_year1_blueprint IS
  'First-year allocation map per batch family, copied forward to new first-year batches until their own Annexure exists.';

COMMIT;
