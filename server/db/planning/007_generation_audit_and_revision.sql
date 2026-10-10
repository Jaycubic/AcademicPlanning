-- server/db/planning/007_generation_audit_and_revision.sql
-- Migration for Phase 4: Plan Persistence, Regeneration Safety, Summary and Generation Result
-- Idempotent schema additions for generation version tracking and audit support

-- Add generation_version to plan_cycle
ALTER TABLE app.plan_cycle
  ADD COLUMN IF NOT EXISTS generation_version INTEGER NOT NULL DEFAULT 0;

-- Add revision to plan_offering
ALTER TABLE app.plan_offering
  ADD COLUMN IF NOT EXISTS revision INTEGER NOT NULL DEFAULT 0;

-- Add revision to plan_section
ALTER TABLE app.plan_section
  ADD COLUMN IF NOT EXISTS revision INTEGER NOT NULL DEFAULT 0;

-- Add change_set_id, reason, operation_type, metadata to plan_audit_log
ALTER TABLE app.plan_audit_log
  ADD COLUMN IF NOT EXISTS change_set_id UUID NULL;

ALTER TABLE app.plan_audit_log
  ADD COLUMN IF NOT EXISTS reason TEXT NULL;

ALTER TABLE app.plan_audit_log
  ADD COLUMN IF NOT EXISTS operation_type TEXT NULL;

ALTER TABLE app.plan_audit_log
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Create index on change_set_id for change set tracking
CREATE INDEX IF NOT EXISTS ix_plan_audit_change_set_id
  ON app.plan_audit_log(change_set_id);
