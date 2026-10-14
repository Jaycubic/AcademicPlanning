-- ==============================================================================
-- Migration / DDL Script: MasterClass Attendance Manual Overrides & Audit Log
-- Schema: app
-- Target Table: app.sports_masterclass_attendance_overrides
-- Purpose: Allows sports staff/admins to manually grant attendance boost (+10%)
--          for MasterClass events when biometric punch failed (event-based boost),
--          and maintain a full audit trail with revert capabilities.
-- ==============================================================================

CREATE SCHEMA IF NOT EXISTS app;

CREATE TABLE IF NOT EXISTS app.sports_masterclass_attendance_overrides (
    id SERIAL PRIMARY KEY,
    registration_id INTEGER NOT NULL,
    event_uid VARCHAR(20) NOT NULL,
    stu_num CHAR(10) NOT NULL,
    student_name VARCHAR(80) NOT NULL,
    event_name VARCHAR(150) NOT NULL,
    boosted_sport_course VARCHAR(120) NOT NULL,
    term NUMERIC NOT NULL,
    boost_percentage NUMERIC(5, 2) NOT NULL DEFAULT 10.00,
    original_attended BOOLEAN NOT NULL DEFAULT FALSE,
    new_attended BOOLEAN NOT NULL DEFAULT TRUE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    override_reason VARCHAR(50) NOT NULL, -- e.g. BIOMETRIC_DEVICE_ERROR, FINGERPRINT_NOT_RECOGNIZED, etc.
    remarks TEXT,
    overridden_by_user_id INTEGER NOT NULL,
    overridden_by_username TEXT NOT NULL,
    overridden_by_role TEXT NOT NULL,
    reverted_by_user_id INTEGER DEFAULT NULL,
    reverted_by_username TEXT DEFAULT NULL,
    reverted_at TIMESTAMP WITH TIME ZONE DEFAULT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),

    CONSTRAINT uq_mc_override_registration UNIQUE (registration_id)
);

CREATE INDEX IF NOT EXISTS ix_mc_override_stu_num 
    ON app.sports_masterclass_attendance_overrides (stu_num);

CREATE INDEX IF NOT EXISTS ix_mc_override_active 
    ON app.sports_masterclass_attendance_overrides (is_active);

CREATE INDEX IF NOT EXISTS ix_mc_override_event_uid 
    ON app.sports_masterclass_attendance_overrides (event_uid);

CREATE INDEX IF NOT EXISTS ix_mc_override_created_at 
    ON app.sports_masterclass_attendance_overrides (created_at DESC);

COMMENT ON TABLE app.sports_masterclass_attendance_overrides IS 'Stores audit logs and manual attendance overrides for MasterClass event registrations';
COMMENT ON COLUMN app.sports_masterclass_attendance_overrides.registration_id IS 'Unique registration ID referencing sports_masterclass_registration.id';
COMMENT ON COLUMN app.sports_masterclass_attendance_overrides.is_active IS 'true = override active (attended +10%), false = reverted back to biometric punch result';
COMMENT ON COLUMN app.sports_masterclass_attendance_overrides.override_reason IS 'Fixed reason code: BIOMETRIC_DEVICE_ERROR, FINGERPRINT_NOT_RECOGNIZED, TECHNICAL_NETWORK_ISSUE, COACH_VERIFIED, OTHER';
