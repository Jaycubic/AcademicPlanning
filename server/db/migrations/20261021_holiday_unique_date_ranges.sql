BEGIN;

ALTER TABLE app.holiday_list
  ADD COLUMN IF NOT EXISTS end_date DATE;

UPDATE app.holiday_list
SET end_date = date
WHERE end_date IS NULL;

ALTER TABLE app.holiday_list
  ALTER COLUMN end_date SET NOT NULL;

WITH ranked_holidays AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY LOWER(BTRIM(holiday)), date, end_date
      ORDER BY id
    ) AS duplicate_rank
  FROM app.holiday_list
)
DELETE FROM app.holiday_list AS holiday
USING ranked_holidays AS ranked
WHERE holiday.id = ranked.id
  AND ranked.duplicate_rank > 1;

CREATE UNIQUE INDEX IF NOT EXISTS uq_holiday_list_name_date_range
  ON app.holiday_list (LOWER(BTRIM(holiday)), date, end_date);

COMMIT;
