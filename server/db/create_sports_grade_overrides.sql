-- =============================================================================
-- Migration: Add Grade Column to Sports Attendance & Create Grade Overrides Table
-- =============================================================================

-- 1. Add grade column to app.sports_attendance
ALTER TABLE app.sports_attendance ADD COLUMN IF NOT EXISTS grade VARCHAR(5);
CREATE INDEX IF NOT EXISTS ix_sports_att_grade ON app.sports_attendance (grade);

-- 2. Add custom_reason column to app.sports_attendance_overrides (for manual reason input)
ALTER TABLE app.sports_attendance_overrides ADD COLUMN IF NOT EXISTS custom_reason TEXT;

-- 3. Create sports_grade_overrides table
CREATE TABLE IF NOT EXISTS app.sports_grade_overrides (
    id SERIAL PRIMARY KEY,
    stu_num CHAR(10) NOT NULL,
    student_name VARCHAR(80) NOT NULL,
    sports_course VARCHAR(120) NOT NULL,
    term NUMERIC NOT NULL,
    original_grade VARCHAR(5) NOT NULL DEFAULT 'U',
    new_grade VARCHAR(5) NOT NULL DEFAULT 'S',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    override_reason VARCHAR(50) NOT NULL,
    custom_reason TEXT,
    overridden_by_user_id INTEGER NOT NULL,
    overridden_by_username TEXT NOT NULL,
    overridden_by_role TEXT NOT NULL,
    reverted_by_user_id INTEGER,
    reverted_by_username TEXT,
    reverted_at TIMESTAMP WITH TIME ZONE,
    coach_name VARCHAR(60),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    CONSTRAINT uq_grade_override_stu_course_term UNIQUE (stu_num, sports_course, term)
);

-- 4. Create indexes on sports_grade_overrides
CREATE INDEX IF NOT EXISTS ix_grade_override_stu_num ON app.sports_grade_overrides (stu_num);
CREATE INDEX IF NOT EXISTS ix_grade_override_active ON app.sports_grade_overrides (is_active);
CREATE INDEX IF NOT EXISTS ix_grade_override_stu_course_term ON app.sports_grade_overrides (stu_num, sports_course, term, is_active);
