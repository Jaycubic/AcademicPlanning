-- Create pg_degree_progress_audit table in app schema
CREATE TABLE IF NOT EXISTS app.pg_degree_progress_audit (
    id SERIAL PRIMARY KEY,
    student_id TEXT NOT NULL,
    student_name TEXT NOT NULL,
    scholastic_name TEXT,
    email TEXT,
    admission_date DATE,
    gpa DECIMAL(4, 2),
    total_required_credits INTEGER,
    remaining_credits_required INTEGER,
    program_credits_attempted INTEGER,
    program_credits_earned INTEGER,
    program_grade_points DECIMAL(6, 2),
    program_quality_points DECIMAL(6, 2),
    discipline_description TEXT,
    major TEXT,
    minor TEXT,
    class_year TEXT,
    my_term TEXT,
    pe_pathway_id TEXT,
    enrollment_status TEXT,
    term_name TEXT,
    term_credits_attempted INTEGER,
    term_credits_earned INTEGER,
    term_credits_enrolled INTEGER,
    cumulative_credits_attempted INTEGER,
    cumulative_gpa DECIMAL(4, 2),
    cumulative_quality_points DECIMAL(6, 2),
    term_gpa DECIMAL(4, 2),
    term_grade_points DECIMAL(6, 2),
    quality_points DECIMAL(6, 2),
    quality_points_transcript DECIMAL(6, 2),
    previous_credits_attempted INTEGER,
    previous_quality_points DECIMAL(6, 2),
    course_connection_id TEXT,
    course_offering_id TEXT,
    course_code TEXT,
    course_title TEXT,
    section_id TEXT,
    start_date DATE,
    end_date DATE,
    ignore_credits_earned BOOLEAN NOT NULL DEFAULT FALSE,
    ignore_gpa_calc BOOLEAN NOT NULL DEFAULT FALSE,
    course_credits_attempted INTEGER,
    course_credits_earned INTEGER,
    credits_offered INTEGER,
    grade TEXT,
    retake BOOLEAN NOT NULL DEFAULT FALSE,
    grade_points_course DECIMAL(4, 2),
    grade_result TEXT,
    pe_group_name TEXT,
    plan_requirement_name TEXT,
    discipline_req_shortname TEXT,
    parent_pe_discipline_req_name TEXT,
    degree_awarded TEXT,
    degree TEXT,
    manual_override BOOLEAN NOT NULL DEFAULT FALSE,
    parent_text TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_pg_audit_student_id ON app.pg_degree_progress_audit (student_id);
CREATE INDEX IF NOT EXISTS idx_pg_audit_student_name ON app.pg_degree_progress_audit (student_name);
CREATE INDEX IF NOT EXISTS idx_pg_audit_email ON app.pg_degree_progress_audit (email);
CREATE INDEX IF NOT EXISTS idx_pg_audit_term_name ON app.pg_degree_progress_audit (term_name);
CREATE INDEX IF NOT EXISTS idx_pg_audit_course_code ON app.pg_degree_progress_audit (course_code);
CREATE INDEX IF NOT EXISTS idx_pg_audit_course_title ON app.pg_degree_progress_audit (course_title);
CREATE INDEX IF NOT EXISTS idx_pg_audit_enrollment_status ON app.pg_degree_progress_audit (enrollment_status);
CREATE INDEX IF NOT EXISTS idx_pg_audit_student_term ON app.pg_degree_progress_audit (student_id, term_name);
