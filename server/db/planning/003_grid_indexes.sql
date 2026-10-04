-- server/db/planning/003_grid_indexes.sql
-- Phase 4: Planning Grid API indexes

CREATE INDEX IF NOT EXISTS ix_plan_offering_cycle_batch_sem 
  ON app.plan_offering(cycle_id, batch, semester_no);
