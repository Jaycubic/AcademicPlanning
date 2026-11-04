-- Keep the Allocate subsections editable without requiring per-section completion.
BEGIN;

UPDATE app.plan_stage_state
SET
  status = 'IN_PROGRESS',
  completed_at = NULL,
  completed_by = NULL,
  note = NULL,
  updated_at = NOW()
WHERE stage_key IN ('ALLOCATION', 'COURSE_REVIEW', 'ELECTIVES')
  AND status = 'COMPLETED';

-- Capacity remains the single completion gate and tracks changes in every Allocate step.
UPDATE app.plan_stage_state AS capacity
SET upstream_versions = COALESCE(capacity.upstream_versions, '{}'::jsonb)
  || jsonb_build_object(
    'SETUP', setup.data_version,
    'ALLOCATION', allocation.data_version,
    'COURSE_REVIEW', course_review.data_version,
    'ELECTIVES', electives.data_version
  )
FROM app.plan_stage_state AS setup,
     app.plan_stage_state AS allocation,
     app.plan_stage_state AS course_review,
     app.plan_stage_state AS electives
WHERE capacity.stage_key = 'CAPACITY'
  AND setup.cycle_id = capacity.cycle_id
  AND setup.stage_key = 'SETUP'
  AND allocation.cycle_id = capacity.cycle_id
  AND allocation.stage_key = 'ALLOCATION'
  AND course_review.cycle_id = capacity.cycle_id
  AND course_review.stage_key = 'COURSE_REVIEW'
  AND electives.cycle_id = capacity.cycle_id
  AND electives.stage_key = 'ELECTIVES'
  AND capacity.status = 'COMPLETED';

COMMIT;
