-- Merge Setup and Negative Cross-Listing into one reopenable workflow stage.
BEGIN;

UPDATE app.plan_stage_state AS setup
SET
  status = CASE
    WHEN setup.status = 'COMPLETED' AND crosslist.status = 'COMPLETED' THEN 'COMPLETED'
    WHEN setup.status = 'REOPENED' OR crosslist.status = 'REOPENED' THEN 'REOPENED'
    WHEN setup.status IN ('IN_PROGRESS', 'COMPLETED')
      OR crosslist.status IN ('IN_PROGRESS', 'COMPLETED') THEN 'IN_PROGRESS'
    ELSE 'NOT_STARTED'
  END,
  data_version = setup.data_version + crosslist.data_version,
  started_at = LEAST(setup.started_at, crosslist.started_at),
  started_by = CASE
    WHEN setup.started_at IS NULL THEN crosslist.started_by
    WHEN crosslist.started_at IS NULL OR setup.started_at <= crosslist.started_at THEN setup.started_by
    ELSE crosslist.started_by
  END,
  completed_at = CASE
    WHEN setup.status = 'COMPLETED' AND crosslist.status = 'COMPLETED'
      THEN GREATEST(setup.completed_at, crosslist.completed_at)
    ELSE NULL
  END,
  completed_by = CASE
    WHEN setup.status <> 'COMPLETED' OR crosslist.status <> 'COMPLETED' THEN NULL
    WHEN setup.completed_at IS NULL THEN crosslist.completed_by
    WHEN crosslist.completed_at IS NULL OR setup.completed_at >= crosslist.completed_at THEN setup.completed_by
    ELSE crosslist.completed_by
  END,
  reopened_at = GREATEST(setup.reopened_at, crosslist.reopened_at),
  reopened_by = CASE
    WHEN setup.reopened_at IS NULL THEN crosslist.reopened_by
    WHEN crosslist.reopened_at IS NULL OR setup.reopened_at >= crosslist.reopened_at THEN setup.reopened_by
    ELSE crosslist.reopened_by
  END,
  note = NULLIF(CONCAT_WS(E'\n', NULLIF(setup.note, ''), NULLIF(crosslist.note, '')), ''),
  updated_at = GREATEST(setup.updated_at, crosslist.updated_at)
FROM app.plan_stage_state AS crosslist
WHERE setup.cycle_id = crosslist.cycle_id
  AND setup.stage_key = 'SETUP'
  AND crosslist.stage_key = 'CROSSLIST';

-- Summed versions preserve mutations from both old stages for downstream stale checks.
UPDATE app.plan_stage_state AS allocation
SET upstream_versions = jsonb_set(
  COALESCE(allocation.upstream_versions, '{}'::jsonb) - 'CROSSLIST',
  '{SETUP}',
  to_jsonb(
    COALESCE((allocation.upstream_versions ->> 'SETUP')::integer, 0)
    + COALESCE((allocation.upstream_versions ->> 'CROSSLIST')::integer, 0)
  ),
  true
)
WHERE allocation.stage_key = 'ALLOCATION';

DELETE FROM app.plan_stage_state
WHERE stage_key = 'CROSSLIST';

ALTER TABLE app.plan_stage_state
  DROP CONSTRAINT IF EXISTS plan_stage_state_stage_key_check;

ALTER TABLE app.plan_stage_state
  ADD CONSTRAINT plan_stage_state_stage_key_check
  CHECK (stage_key IN ('SETUP','ALLOCATION','COURSE_REVIEW','ELECTIVES','CAPACITY','SECTIONING','FACULTY','FINAL'));

COMMIT;
