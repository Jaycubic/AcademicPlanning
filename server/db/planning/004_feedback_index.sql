-- server/db/planning/004_feedback_index.sql

CREATE TABLE IF NOT EXISTS app.plan_feedback_index (
  id BIGSERIAL PRIMARY KEY,
  faculty_norm TEXT NOT NULL,                -- normalizeName(raw)
  faculty_name_raw TEXT NOT NULL,
  slot TEXT NOT NULL CHECK (slot IN ('PRIMARY','SECONDARY','THIRD','FOURTH')),
  term TEXT NOT NULL, 
  term_sort INTEGER NOT NULL,
  course_offering TEXT NOT NULL, 
  course_code TEXT,
  instructor_avg DOUBLE PRECISION, 
  course_avg DOUBLE PRECISION,
  responses INTEGER, 
  weighted_avg DOUBLE PRECISION, 
  credits INTEGER,
  source_row_id INTEGER NOT NULL, 
  built_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_pfi_norm_term ON app.plan_feedback_index (faculty_norm, term_sort DESC);
CREATE INDEX IF NOT EXISTS ix_pfi_course ON app.plan_feedback_index (course_code, faculty_norm);
