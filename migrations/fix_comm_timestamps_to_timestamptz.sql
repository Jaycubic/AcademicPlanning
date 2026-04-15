-- migrations/fix_comm_timestamps_to_timestamptz.sql
-- Converts plain TIMESTAMP columns to TIMESTAMPTZ in all three comm tables.
-- This is required because sqlx maps Rust DateTime<Utc> to TIMESTAMPTZ.
-- Safe to run multiple times (USING cast is idempotent when already TIMESTAMPTZ).
--
-- Run on the server:
--   psql -U <user> -d <db> -f fix_comm_timestamps_to_timestamptz.sql

BEGIN;

-- 1. Message types
ALTER TABLE app.communication_message_types
  ALTER COLUMN created_at TYPE TIMESTAMPTZ
    USING COALESCE(created_at AT TIME ZONE 'UTC', NOW()),
  ALTER COLUMN updated_at TYPE TIMESTAMPTZ
    USING COALESCE(updated_at AT TIME ZONE 'UTC', NOW());

-- 2. Email configurations
ALTER TABLE app.email_configurations
  ALTER COLUMN created_at TYPE TIMESTAMPTZ
    USING COALESCE(created_at AT TIME ZONE 'UTC', NOW()),
  ALTER COLUMN updated_at TYPE TIMESTAMPTZ
    USING COALESCE(updated_at AT TIME ZONE 'UTC', NOW());

-- 3. Student communication logs
ALTER TABLE app.student_communication_logs
  ALTER COLUMN sent_at TYPE TIMESTAMPTZ
    USING COALESCE(sent_at AT TIME ZONE 'UTC', NOW()),
  ALTER COLUMN created_at TYPE TIMESTAMPTZ
    USING COALESCE(created_at AT TIME ZONE 'UTC', NOW());

COMMIT;

-- Verify (should all say "timestamp with time zone"):
SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'app'
  AND table_name IN (
    'communication_message_types',
    'email_configurations',
    'student_communication_logs'
  )
  AND column_name IN ('created_at', 'updated_at', 'sent_at')
ORDER BY table_name, column_name;
