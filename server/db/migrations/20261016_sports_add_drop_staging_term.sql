-- Required to associate Add/Drop events with the correct registration term.
ALTER TABLE app.sports_add_drop_staging
  ADD COLUMN IF NOT EXISTS term NUMERIC;

  ALTER TABLE app.sports_loaded_attendance
  ALTER COLUMN term DROP DEFAULT;

  ALTER TABLE app.sports_loaded_attendance
  ALTER COLUMN term SET NOT NULL;
