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
