-- ==============================================================================
-- Migration / DDL Script: Sports Loaded Attendance (Offline / External Courses)
-- Schema: app
-- Target Table: app.sports_loaded_attendance
-- Purpose: Stores manual/offline attendance loaded from Google Sheet ("LoadSportsAttendance")
--          for sports courses conducted outside the university for extended periods.
--          Integrated with background intelligence date prediction in generateSportsAttendance.
-- ==============================================================================

-- 1. Ensure the app schema exists
CREATE SCHEMA IF NOT EXISTS app;

-- 2. Create the sports_loaded_attendance table
CREATE TABLE IF NOT EXISTS app.sports_loaded_attendance (
    id SERIAL PRIMARY KEY,
    stu_num CHAR(10) NOT NULL,
    student_name VARCHAR(80),
    sports_course VARCHAR(120) NOT NULL,
    term NUMERIC DEFAULT 1,
    coach_name VARCHAR(60),
    attended_count INTEGER NOT NULL DEFAULT 0,
    absent_count INTEGER NOT NULL DEFAULT 0,
    total_sessions INTEGER NOT NULL DEFAULT 0,
    attendance_percentage NUMERIC(5, 2) NOT NULL DEFAULT 0.0,
    calculated_grade VARCHAR(5) NOT NULL DEFAULT 'U',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    synced_by VARCHAR(100) DEFAULT 'GoogleSheet',
    synced_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),

    -- Prevent duplicate active loaded records for the same student, course, and term
    CONSTRAINT uq_sports_loaded_att_stu_course_term UNIQUE (stu_num, sports_course, term)
);

-- 3. Create Performance & Lookup Indexes
CREATE INDEX IF NOT EXISTS ix_sports_loaded_att_stu_num 
    ON app.sports_loaded_attendance (stu_num);

CREATE INDEX IF NOT EXISTS ix_sports_loaded_att_course 
    ON app.sports_loaded_attendance (sports_course);

CREATE INDEX IF NOT EXISTS ix_sports_loaded_att_active 
    ON app.sports_loaded_attendance (is_active);

CREATE INDEX IF NOT EXISTS ix_sports_loaded_att_lookup 
    ON app.sports_loaded_attendance (stu_num, sports_course, term, is_active);

CREATE INDEX IF NOT EXISTS ix_sports_loaded_att_synced_at 
    ON app.sports_loaded_attendance (synced_at DESC);

-- 4. Documentation Comments
COMMENT ON TABLE app.sports_loaded_attendance IS 'Stores offline/external sports attendance loaded from Google Sheet for courses conducted outside campus without biometric logs';
COMMENT ON COLUMN app.sports_loaded_attendance.attended_count IS 'Total attended session count (P)';
COMMENT ON COLUMN app.sports_loaded_attendance.absent_count IS 'Total absent session count (A)';
COMMENT ON COLUMN app.sports_loaded_attendance.attendance_percentage IS 'Attendance percentage (attended / total * 100)';
COMMENT ON COLUMN app.sports_loaded_attendance.calculated_grade IS 'S if percentage >= 75%, U otherwise';
