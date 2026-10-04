-- server/db/planning/002_annexure_student_courses_source.sql
-- Extension to app.annexurestudentcourses to capture Major/Minor route and annexure origin

ALTER TABLE app.annexurestudentcourses ADD COLUMN IF NOT EXISTS source_type TEXT;   -- 'MAJOR'|'SECONDARY_MAJOR'|'MINOR'
ALTER TABLE app.annexurestudentcourses ADD COLUMN IF NOT EXISTS annexure_id INTEGER;
CREATE INDEX IF NOT EXISTS ix_asc_ay_batch_sem_code ON app.annexurestudentcourses (academic_year, batch, semester, course_code);
