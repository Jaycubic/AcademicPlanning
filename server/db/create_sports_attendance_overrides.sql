-- ==============================================================================
-- Migration / DDL Script: Sports Attendance Manual Overrides & Audit Log
-- Schema: app
-- Target Table: app.sports_attendance_overrides
-- ==============================================================================

-- 1. Ensure the schema exists
CREATE SCHEMA IF NOT EXISTS app;

-- 2. Create the sports_attendance_overrides table
CREATE TABLE IF NOT EXISTS app.sports_attendance_overrides (
    id SERIAL PRIMARY KEY,
    stu_num CHAR(10) NOT NULL,
    sports_course VARCHAR(120) NOT NULL,
    term NUMERIC NOT NULL,
    punchdate VARCHAR(10) NOT NULL, -- DD-MM-YYYY format
    original_attendance CHAR(1) NOT NULL DEFAULT 'A',
    new_attendance CHAR(1) NOT NULL DEFAULT 'P',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    override_reason VARCHAR(50) NOT NULL,
    overridden_by_user_id INTEGER NOT NULL,
    overridden_by_username TEXT NOT NULL,
    overridden_by_role TEXT NOT NULL,
    reverted_by_user_id INTEGER DEFAULT NULL,
    reverted_by_username TEXT DEFAULT NULL,
    reverted_at TIMESTAMP WITH TIME ZONE DEFAULT NULL,
    student_name VARCHAR(80) NOT NULL,
    coach_name VARCHAR(60) DEFAULT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),

    -- Ensure a student cannot have duplicate active/inactive conflict records for the same slot
    CONSTRAINT uq_override_stu_course_term_date UNIQUE (stu_num, sports_course, term, punchdate)
);

-- 3. Create Performance & Lookup Indexes
CREATE INDEX IF NOT EXISTS ix_override_stu_num 
    ON app.sports_attendance_overrides (stu_num);

CREATE INDEX IF NOT EXISTS ix_override_active 
    ON app.sports_attendance_overrides (is_active);

CREATE INDEX IF NOT EXISTS ix_override_stu_active 
    ON app.sports_attendance_overrides (stu_num, is_active);

CREATE INDEX IF NOT EXISTS ix_override_created_at 
    ON app.sports_attendance_overrides (created_at DESC);

-- 4. Add Documentation Comments
COMMENT ON TABLE app.sports_attendance_overrides IS 'Stores audit logs and source-of-truth manual attendance overrides (Absent -> Present)';
COMMENT ON COLUMN app.sports_attendance_overrides.punchdate IS 'Date in DD-MM-YYYY format matching sports_attendance.punchdate';
COMMENT ON COLUMN app.sports_attendance_overrides.original_attendance IS 'Always A — only absent records can be overridden';
COMMENT ON COLUMN app.sports_attendance_overrides.new_attendance IS 'Always P — overrides flip absent to present';
COMMENT ON COLUMN app.sports_attendance_overrides.is_active IS 'true = override in effect (treated as Present), false = reverted (back to Absent)';
COMMENT ON COLUMN app.sports_attendance_overrides.override_reason IS 'Code: MEDICAL, FINGERPRINT, DEVICE_ERROR, LATE_ARRIVAL, OTHER';


-- ==============================================================================
-- (Reference) app.sports_attendance base table definition
-- Run this block only if the base table does not already exist in your database
-- ==============================================================================
CREATE TABLE IF NOT EXISTS app.sports_attendance (
    id SERIAL PRIMARY KEY,
    stu_num CHAR(10) NOT NULL,
    student_name VARCHAR(80) NOT NULL,
    sports_course VARCHAR(120) NOT NULL,
    coach_name VARCHAR(60) NOT NULL,
    term NUMERIC NOT NULL,
    punchdate VARCHAR(10) NOT NULL,
    punchtime VARCHAR(5) DEFAULT NULL,
    weekday VARCHAR(30) NOT NULL,
    attendance CHAR(1) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_sports_attendance_stu_course_term_date UNIQUE (stu_num, sports_course, term, punchdate)
);

CREATE INDEX IF NOT EXISTS ix_sports_att_stu_num ON app.sports_attendance (stu_num);
CREATE INDEX IF NOT EXISTS ix_sports_att_sports_course ON app.sports_attendance (sports_course);
CREATE INDEX IF NOT EXISTS ix_sports_att_punchdate ON app.sports_attendance (punchdate);
CREATE INDEX IF NOT EXISTS ix_sports_att_attendance ON app.sports_attendance (attendance);
CREATE INDEX IF NOT EXISTS ix_sports_att_stu_num_course_date ON app.sports_attendance (stu_num, sports_course, punchdate);
