-- migrations/create_credits_audit_tables.sql
-- Credits Audit: major and minor earned-credit shortfall tables.
-- Year 4 (graduating) only.
-- Run once on the server:
--   psql -U <user> -d <db> -f migrations/create_credits_audit_tables.sql

BEGIN;

-- ── 1. Major Credits Shortfall ─────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS app.major_credits_shortfall (
  id                    SERIAL PRIMARY KEY,
  student_id            TEXT        NOT NULL,
  student_name          TEXT        NOT NULL,
  batch                 TEXT        NOT NULL,
  academic_year         TEXT        NOT NULL,
  semester              TEXT        NOT NULL,
  major                 TEXT        NOT NULL,
  minor                 TEXT        NOT NULL DEFAULT '',
  major_earned_credits  NUMERIC(6,2) NOT NULL DEFAULT 0,
  total_earned_credits  NUMERIC(6,2) NOT NULL DEFAULT 0,
  audit_date            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_mcr_student_id
  ON app.major_credits_shortfall (student_id);

CREATE INDEX IF NOT EXISTS idx_mcr_batch
  ON app.major_credits_shortfall (batch);

CREATE INDEX IF NOT EXISTS idx_mcr_academic_year
  ON app.major_credits_shortfall (academic_year);

CREATE INDEX IF NOT EXISTS idx_mcr_semester
  ON app.major_credits_shortfall (semester);

CREATE UNIQUE INDEX IF NOT EXISTS idx_mcr_unique
  ON app.major_credits_shortfall (student_id, batch, academic_year, semester);

-- ── 2. Minor Credits Shortfall ─────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS app.minor_credits_shortfall (
  id                    SERIAL PRIMARY KEY,
  student_id            TEXT        NOT NULL,
  student_name          TEXT        NOT NULL,
  batch                 TEXT        NOT NULL,
  academic_year         TEXT        NOT NULL,
  semester              TEXT        NOT NULL,
  major                 TEXT        NOT NULL DEFAULT '',
  minor                 TEXT        NOT NULL,
  minor_earned_credits  NUMERIC(6,2) NOT NULL DEFAULT 0,
  total_earned_credits  NUMERIC(6,2) NOT NULL DEFAULT 0,
  audit_date            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_mncr_student_id
  ON app.minor_credits_shortfall (student_id);

CREATE INDEX IF NOT EXISTS idx_mncr_batch
  ON app.minor_credits_shortfall (batch);

CREATE INDEX IF NOT EXISTS idx_mncr_academic_year
  ON app.minor_credits_shortfall (academic_year);

CREATE INDEX IF NOT EXISTS idx_mncr_semester
  ON app.minor_credits_shortfall (semester);

CREATE UNIQUE INDEX IF NOT EXISTS idx_mncr_unique
  ON app.minor_credits_shortfall (student_id, batch, academic_year, semester);

COMMIT;

-- Verify
SELECT schemaname, tablename
FROM pg_tables
WHERE schemaname = 'app'
  AND tablename IN ('major_credits_shortfall', 'minor_credits_shortfall')
ORDER BY tablename;
