ALTER TABLE app.holiday_list
  ADD COLUMN IF NOT EXISTS end_date DATE;

UPDATE app.holiday_list
SET end_date = date
WHERE end_date IS NULL;

ALTER TABLE app.holiday_list
  ALTER COLUMN end_date SET NOT NULL;
