-- server/db/planning/005_master_alias.sql
-- Migration: Master Aliases for mapping Annexure department/area variations

CREATE TABLE IF NOT EXISTS app.plan_master_alias (
  id SERIAL PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('DEPARTMENT','AREA')),
  alias_norm TEXT NOT NULL,                  -- normName(raw text from the Annexure)
  raw_example TEXT,
  target_id INTEGER NOT NULL,                -- department.id or area.id
  created_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (kind, alias_norm)
);

CREATE INDEX IF NOT EXISTS idx_plan_master_alias_kind_norm ON app.plan_master_alias (kind, alias_norm);
