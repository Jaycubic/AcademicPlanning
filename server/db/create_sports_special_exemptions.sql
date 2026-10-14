-- =============================================================================
-- Migration: Create Sports Special Exemptions Table
-- Purpose: Audit & state for Sports Director (SportsSuperAdmin) Special Exemptions
-- =============================================================================

CREATE TABLE IF NOT EXISTS app.sports_special_exemptions (
    id SERIAL PRIMARY KEY,
    stu_num CHAR(10) NOT NULL,
    student_name VARCHAR(80) NOT NULL,
    sports_course VARCHAR(120) NOT NULL,
    term NUMERIC NOT NULL,
    coach_name VARCHAR(60),
    original_percentage NUMERIC(5, 2) NOT NULL DEFAULT 0.0,
    exemption_percentage NUMERIC(5, 2) NOT NULL DEFAULT 0.0,
    final_percentage NUMERIC(5, 2) NOT NULL DEFAULT 0.0,
    original_grade VARCHAR(5) NOT NULL DEFAULT 'U',
    new_grade VARCHAR(5) NOT NULL DEFAULT 'S',
    comment TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    exempted_by_user_id INTEGER NOT NULL,
    exempted_by_username TEXT NOT NULL,
    exempted_by_role TEXT NOT NULL,
    reverted_by_user_id INTEGER,
    reverted_by_username TEXT,
    reverted_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    CONSTRAINT uq_special_exemption_stu_course_term UNIQUE (stu_num, sports_course, term)
);

CREATE INDEX IF NOT EXISTS ix_special_exemption_stu_num ON app.sports_special_exemptions (stu_num);
CREATE INDEX IF NOT EXISTS ix_special_exemption_active ON app.sports_special_exemptions (is_active);
CREATE INDEX IF NOT EXISTS ix_special_exemption_lookup ON app.sports_special_exemptions (stu_num, sports_course, term, is_active);
