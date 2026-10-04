-- server/db/planning/001_planning_schema.sql
-- Idempotent schema definition for Academic Planning Engine (Phase 1)
-- Schema: app

CREATE SCHEMA IF NOT EXISTS app;

CREATE TABLE IF NOT EXISTS app.plan_cycle (
  id SERIAL PRIMARY KEY,
  academic_year TEXT NOT NULL UNIQUE,              -- display, e.g. 'AY 2027-28'
  annexure_academic_year TEXT NOT NULL,            -- value used to filter annexure/annexurestudentcourses
  status TEXT NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT','DEMAND_READY','SECTIONED','FACULTY_ENTRY','UNDER_REVIEW','LOCKED')),
  is_baseline BOOLEAN NOT NULL DEFAULT FALSE,      -- TRUE for the imported Excel plan (golden reference)
  prior_cycle_id INTEGER REFERENCES app.plan_cycle(id),
  default_capacity INTEGER NOT NULL DEFAULT 40 CHECK (default_capacity BETWEEN 1 AND 1000),
  min_tail_ratio NUMERIC(3,2) NOT NULL DEFAULT 0.75 CHECK (min_tail_ratio BETWEEN 0.10 AND 1.00),
  sectioning_strategy TEXT NOT NULL DEFAULT 'FILL_THEN_REBALANCE' CHECK (sectioning_strategy IN ('FILL_THEN_REBALANCE','EVEN')),
  workload_credits_per_faculty INTEGER NOT NULL DEFAULT 12,
  config JSONB NOT NULL DEFAULT '{}'::jsonb,       -- see planningConfig.js
  created_by INTEGER,
  locked_at TIMESTAMPTZ,
  locked_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS app.plan_course_policy (
  id SERIAL PRIMARY KEY,
  cycle_id INTEGER NOT NULL REFERENCES app.plan_cycle(id) ON DELETE CASCADE,
  batch TEXT,
  course_code TEXT,
  area TEXT,                                       -- at least one NOT NULL (CHECK below)
  capacity INTEGER CHECK (capacity IS NULL OR capacity BETWEEN 1 AND 1000),
  min_tail_ratio NUMERIC(3,2),
  notes TEXT,
  created_by INTEGER,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (batch IS NOT NULL OR course_code IS NOT NULL OR area IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_plan_policy_scope ON app.plan_course_policy
  (cycle_id, COALESCE(batch,''), COALESCE(course_code,''), COALESCE(area,''));

CREATE TABLE IF NOT EXISTS app.plan_section_id_rule (
  id SERIAL PRIMARY KEY,
  priority INTEGER NOT NULL,                       -- lower = evaluated first
  batch_regex TEXT NOT NULL,                       -- JS/Rust-compatible regex, anchored
  unit_regex TEXT NOT NULL DEFAULT '.*',           -- matched against parsed unit: SEM | TERM | SUMMER
  program_prefix TEXT NOT NULL,                    -- 'UG','PG','MSC','PHD','PGPEI'
  unit_token TEXT NOT NULL,                        -- 'SEM','TERM','T'
  number_mode TEXT NOT NULL CHECK (number_mode IN ('FROM_SEMESTER','FIXED')),
  fixed_number INTEGER,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS app.plan_course_owner (   -- authoritative default owner per course code
  id SERIAL PRIMARY KEY,
  course_code TEXT NOT NULL UNIQUE,
  area TEXT NOT NULL,
  department TEXT NOT NULL,
  school TEXT NOT NULL,
  area_id INTEGER REFERENCES app.area(id),
  department_id INTEGER REFERENCES app.department(id),
  school_id INTEGER REFERENCES app.school(id),
  source TEXT NOT NULL DEFAULT 'XLSX',             -- XLSX | MANUAL | PRIOR_PLAN
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS app.plan_offering (
  id SERIAL PRIMARY KEY,
  cycle_id INTEGER NOT NULL REFERENCES app.plan_cycle(id) ON DELETE CASCADE,
  batch TEXT NOT NULL,
  semester TEXT NOT NULL,                          -- semester = raw label e.g. 'Term-4'
  semester_unit TEXT,
  semester_no INTEGER,                             -- parsed (semesterParser)
  course_code TEXT NOT NULL,
  course_title TEXT NOT NULL,
  credits NUMERIC(4,1) NOT NULL,
  area TEXT,
  department TEXT,
  school TEXT,                                     -- owner snapshot (Excel K/L/M)
  department_id INTEGER,
  school_id INTEGER,                               -- resolved FKs (may be NULL -> V011)
  major_attribute TEXT,
  minor_attribute TEXT,                            -- 'Core' | 'Elective' | 'Foundation Core' | 'Capstone' | '-'
  demand_count INTEGER NOT NULL DEFAULT 0,
  major_demand INTEGER NOT NULL DEFAULT 0,
  secondary_major_demand INTEGER NOT NULL DEFAULT 0,
  minor_demand INTEGER NOT NULL DEFAULT 0,
  capacity_resolved INTEGER,                       -- result of capacityResolver at last (re)section
  sessions INTEGER,                                -- from annexure.sessions (timetable readiness)
  source TEXT NOT NULL CHECK (source IN ('DEMAND','COPY_FORWARD','MANUAL','XLSX')),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','CANCELLED')),
  flags JSONB NOT NULL DEFAULT '{}'::jsonb,        -- e.g. {"attribute_mixed":true,"owner_unresolved":true}
  annexure_id INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (cycle_id, batch, semester, course_code)
);

CREATE INDEX IF NOT EXISTS ix_plan_offering_cycle_dept ON app.plan_offering (cycle_id, department_id);
CREATE INDEX IF NOT EXISTS ix_plan_offering_cycle_code ON app.plan_offering (cycle_id, course_code);

CREATE TABLE IF NOT EXISTS app.plan_section (
  id SERIAL PRIMARY KEY,
  cycle_id INTEGER NOT NULL REFERENCES app.plan_cycle(id) ON DELETE CASCADE,
  offering_id INTEGER NOT NULL REFERENCES app.plan_offering(id) ON DELETE CASCADE,
  -- denormalised for grid speed (kept in sync by services; never edit directly):
  batch TEXT NOT NULL,
  semester TEXT NOT NULL,
  course_code TEXT NOT NULL,
  seq INTEGER NOT NULL,                            -- 1-based order within offering
  section_id TEXT,                                 -- 'UGSEM3A' | bare 'UGSEM3' | NULL (unassignable)
  section_letters TEXT,                            -- 'A' | 'ABCD' (merged) | NULL
  merged_letters TEXT[],                           -- NULL unless merged
  is_merged BOOLEAN NOT NULL DEFAULT FALSE,
  capacity INTEGER CHECK (capacity IS NULL OR capacity BETWEEN 1 AND 1000),
  enrolled INTEGER NOT NULL DEFAULT 0,             -- students the engine placed (0 for copy-forward)
  major_attribute TEXT,
  minor_attribute TEXT,                            -- override of offering values; NULL = inherit
  remark TEXT,
  source TEXT NOT NULL CHECK (source IN ('ENGINE','COPY_FORWARD','MANUAL','XLSX')),
  locked BOOLEAN NOT NULL DEFAULT FALSE,           -- engine must not touch
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','CANCELLED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (offering_id, seq)
);

CREATE INDEX IF NOT EXISTS ix_plan_section_cycle ON app.plan_section (cycle_id, status);
CREATE INDEX IF NOT EXISTS ix_plan_section_offering ON app.plan_section (offering_id);
CREATE INDEX IF NOT EXISTS ix_plan_section_sid ON app.plan_section (cycle_id, section_id);

CREATE TABLE IF NOT EXISTS app.plan_section_faculty (
  id SERIAL PRIMARY KEY,
  section_pk INTEGER NOT NULL REFERENCES app.plan_section(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('PRIMARY','SECONDARY')),
  faculty_id INTEGER REFERENCES app.faculty(id) ON DELETE SET NULL,
  faculty_name_raw TEXT,                           -- what the HOD typed / Excel had ('TBD', 'Prof. X')
  is_tbd BOOLEAN NOT NULL DEFAULT FALSE,
  is_new BOOLEAN NOT NULL DEFAULT FALSE,           -- 'New Visiting Faculty member'
  employment_type TEXT,                            -- Regular | Visiting | Adjunct | Academic Specialist
  credits NUMERIC(4,1),
  assigned_by INTEGER,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (section_pk, role)
);

CREATE INDEX IF NOT EXISTS ix_plan_sf_faculty ON app.plan_section_faculty (faculty_id);

CREATE TABLE IF NOT EXISTS app.plan_submission (
  id SERIAL PRIMARY KEY,
  cycle_id INTEGER NOT NULL REFERENCES app.plan_cycle(id) ON DELETE CASCADE,
  department_id INTEGER NOT NULL REFERENCES app.department(id),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','SUBMITTED','RETURNED','APPROVED')),
  submitted_by INTEGER,
  submitted_at TIMESTAMPTZ,
  reviewed_by INTEGER,
  reviewed_at TIMESTAMPTZ,
  review_note TEXT,
  completeness JSONB NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (cycle_id, department_id)
);

CREATE TABLE IF NOT EXISTS app.plan_faculty_alias (
  id SERIAL PRIMARY KEY,
  alias_norm TEXT NOT NULL UNIQUE,                 -- normalizers.normalizeName(raw)
  faculty_id INTEGER NOT NULL REFERENCES app.faculty(id) ON DELETE CASCADE,
  confirmed_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS app.plan_audit_log (
  id BIGSERIAL PRIMARY KEY,
  cycle_id INTEGER,
  entity TEXT NOT NULL,
  entity_id TEXT,
  action TEXT NOT NULL,
  before JSONB,
  after JSONB,
  user_id INTEGER,
  username TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_plan_audit_cycle ON app.plan_audit_log (cycle_id, created_at DESC);
