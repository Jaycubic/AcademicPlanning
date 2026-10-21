-- ==============================================================================
-- Migration / DDL Script: Sports Class Cancellations (Individual & Class-wide)
-- Schema: app
-- Target Table: app.sports_class_cancellations
-- ==============================================================================

-- 1. Ensure the app schema exists
CREATE SCHEMA IF NOT EXISTS app;

-- 2. Create the sports_class_cancellations table
CREATE TABLE IF NOT EXISTS app.sports_class_cancellations (
    id SERIAL PRIMARY KEY,
    
    -- Cancellation Scope: 'ALL' (for all students in the class) or 'INDIVIDUAL' (for a single student)
    cancellation_scope VARCHAR(20) NOT NULL CHECK (cancellation_scope IN ('ALL', 'INDIVIDUAL')),
    
    -- Course & Term identification
    sports_course VARCHAR(200) NOT NULL,
    term NUMERIC NOT NULL,
    
    -- Date & Time details of the cancelled session
    cancellation_date DATE NOT NULL,              -- YYYY-MM-DD (ISO) matching sports_course_setup.date
    punchdate VARCHAR(10) NOT NULL,               -- DD-MM-YYYY format matching sports_attendance.punchdate
    time_slot VARCHAR(50) DEFAULT NULL,           -- e.g., '06:00-07:00'
    start_time TIME DEFAULT NULL,
    end_time TIME DEFAULT NULL,
    
    -- Student details (populated when cancellation_scope = 'INDIVIDUAL', NULL when 'ALL')
    stu_num CHAR(10) DEFAULT NULL,
    student_name VARCHAR(80) DEFAULT NULL,
    coach_name VARCHAR(60) DEFAULT NULL,
    
    -- Reason & Documentation
    reason_category VARCHAR(50) NOT NULL,         -- WEATHER, FACILITY_UNAVAILABLE, FACULTY_ABSENT, MEDICAL_EXEMPTION, EVENT_DUTY, HOLIDAY, SPORTS_CLASS_ENDED, OTHER
    reason_details TEXT DEFAULT NULL,             -- Optional notes/explanation
    
    -- Lifecycle & Status
    is_active BOOLEAN NOT NULL DEFAULT TRUE,       -- TRUE = class is cancelled; FALSE = cancellation was reverted/restored
    
    -- Audit trail for who cancelled
    cancelled_by_user_id INTEGER NOT NULL,
    cancelled_by_username TEXT NOT NULL,
    cancelled_by_role TEXT NOT NULL,
    
    -- Audit trail for who reverted (if un-cancelled)
    reverted_by_user_id INTEGER DEFAULT NULL,
    reverted_by_username TEXT DEFAULT NULL,
    reverted_at TIMESTAMP WITH TIME ZONE DEFAULT NULL,
    
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

-- 3. Unique Constraints (prevent duplicate active cancellations for the exact same slot)
-- For individual cancellation: one active record per student + course + term + date
CREATE UNIQUE INDEX IF NOT EXISTS uq_sports_cancellation_individual_active
    ON app.sports_class_cancellations (stu_num, sports_course, term, cancellation_date)
    WHERE is_active = TRUE AND cancellation_scope = 'INDIVIDUAL' AND stu_num IS NOT NULL;

-- For all-students class cancellation: one active record per course + term + date
CREATE UNIQUE INDEX IF NOT EXISTS uq_sports_cancellation_all_active
    ON app.sports_class_cancellations (sports_course, term, cancellation_date)
    WHERE is_active = TRUE AND cancellation_scope = 'ALL';

-- 4. Performance & Lookup Indexes
CREATE INDEX IF NOT EXISTS ix_sports_cancellation_active
    ON app.sports_class_cancellations (is_active);

CREATE INDEX IF NOT EXISTS ix_sports_cancellation_course_term_date
    ON app.sports_class_cancellations (sports_course, term, cancellation_date)
    WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS ix_sports_cancellation_stu_num
    ON app.sports_class_cancellations (stu_num)
    WHERE stu_num IS NOT NULL AND is_active = TRUE;

CREATE INDEX IF NOT EXISTS ix_sports_cancellation_punchdate
    ON app.sports_class_cancellations (punchdate)
    WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS ix_sports_cancellation_created_at
    ON app.sports_class_cancellations (created_at DESC);

-- 5. Add Schema Comments
COMMENT ON TABLE app.sports_class_cancellations IS 'Stores schedule cancellations for sports classes, either for an individual student or for all students enrolled in the class session.';
COMMENT ON COLUMN app.sports_class_cancellations.cancellation_scope IS 'ALL: Entire class session is cancelled for all students; INDIVIDUAL: Only cancelled for specific stu_num.';
COMMENT ON COLUMN app.sports_class_cancellations.cancellation_date IS 'ISO date (YYYY-MM-DD) matching sports_course_setup.date';
COMMENT ON COLUMN app.sports_class_cancellations.punchdate IS 'DD-MM-YYYY string matching sports_attendance.punchdate';
COMMENT ON COLUMN app.sports_class_cancellations.is_active IS 'TRUE = cancellation active (session skipped in attendance build), FALSE = reverted';
