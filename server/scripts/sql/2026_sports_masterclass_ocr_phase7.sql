-- OCR Phase 7 — Transaction Date Verification columns
-- Run once against the academicplanning database.
-- All columns use IF NOT EXISTS so re-running is safe.

ALTER TABLE app.sports_masterclass_payment_processing
    ADD COLUMN IF NOT EXISTS ocr_extracted_date       DATE,
    ADD COLUMN IF NOT EXISTS date_verification_status VARCHAR(30) DEFAULT 'PENDING',
    ADD COLUMN IF NOT EXISTS date_difference_hours    NUMERIC(6, 2);

-- Drop old constraint if it exists (safe re-run)
ALTER TABLE app.sports_masterclass_payment_processing
    DROP CONSTRAINT IF EXISTS chk_masterclass_date_status;

ALTER TABLE app.sports_masterclass_payment_processing
    ADD CONSTRAINT chk_masterclass_date_status CHECK (
        date_verification_status IN ('PENDING', 'VERIFIED', 'STALE_DATE', 'FUTURE_DATE', 'UNDETECTED')
    );

CREATE INDEX IF NOT EXISTS ix_masterclass_payproc_date_status
    ON app.sports_masterclass_payment_processing (date_verification_status);
