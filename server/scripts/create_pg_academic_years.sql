-- Create pg_academic_years table in app schema
CREATE TABLE IF NOT EXISTS app.pg_academic_years (
    id SERIAL PRIMARY KEY,
    batch TEXT NOT NULL UNIQUE,
    valid_academic_years JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_pg_academic_years_batch ON app.pg_academic_years (batch);
CREATE INDEX IF NOT EXISTS idx_pg_academic_years_updated_at ON app.pg_academic_years (updated_at);
