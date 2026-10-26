ALTER TABLE app.studentsmajorminor
  ADD COLUMN IF NOT EXISTS discipline_selection_approval TEXT;

ALTER TABLE app.studentsmajorminor
  ALTER COLUMN batch DROP NOT NULL;

CREATE TABLE IF NOT EXISTS app.studentsmajorminor_import_state (
  id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  initial_snapshot_completed BOOLEAN NOT NULL DEFAULT FALSE,
  last_gmail_message_id TEXT,
  last_imported_at TIMESTAMPTZ
);

INSERT INTO app.studentsmajorminor_import_state (id)
VALUES (TRUE)
ON CONFLICT (id) DO NOTHING;
