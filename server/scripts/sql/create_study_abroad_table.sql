-- Create Study Abroad Table
CREATE TABLE IF NOT EXISTS app.study_abroad (
    id SERIAL PRIMARY KEY,
    student_id TEXT NOT NULL,
    course_id TEXT,
    batch TEXT,
    course_code TEXT,
    course_name TEXT,
    credits TEXT,
    flame_course_mapped TEXT,
    category TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Basic indexes for performance
CREATE INDEX IF NOT EXISTS idx_study_abroad_student_id ON app.study_abroad(student_id);
CREATE INDEX IF NOT EXISTS idx_study_abroad_course_code ON app.study_abroad(course_code);
CREATE INDEX IF NOT EXISTS idx_study_abroad_batch ON app.study_abroad(batch);
CREATE INDEX IF NOT EXISTS idx_study_abroad_category ON app.study_abroad(category);
CREATE INDEX IF NOT EXISTS idx_study_abroad_flame_mapped ON app.study_abroad(flame_course_mapped);
