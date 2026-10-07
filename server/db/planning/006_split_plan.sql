-- server/db/planning/006_split_plan.sql
-- Migration for Phase 14: Flexible Sectioning & Split Designer
-- Idempotent schema additions

ALTER TABLE app.plan_offering
  ADD COLUMN IF NOT EXISTS split_plan JSONB;

ALTER TABLE app.plan_course_policy
  ADD COLUMN IF NOT EXISTS balance TEXT
  CHECK (balance IS NULL OR balance IN ('EVEN', 'FILL_THEN_REBALANCE'));
