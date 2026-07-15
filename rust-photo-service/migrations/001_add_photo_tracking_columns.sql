-- ============================================================
-- Migration: Add photo upload tracking & ID card generation
-- Table:     studentdata
-- Run on:    Production MySQL
-- ============================================================

-- 1. Track when the student photo was uploaded/updated
ALTER TABLE studentdata
  ADD COLUMN `Photo_Uploaded_At` DATETIME NULL DEFAULT NULL
  COMMENT 'Timestamp of last photo upload/update via the portal or admin';

-- 2. Track whether an ID card PDF has been generated for this student
ALTER TABLE studentdata
  ADD COLUMN `IdCardGeneratedStatus` TINYINT(1) NOT NULL DEFAULT 0
  COMMENT '0 = not generated, 1 = generated';

-- 3. Track when the ID card was last generated
ALTER TABLE studentdata
  ADD COLUMN `IdCardGenerated_At` DATETIME NULL DEFAULT NULL
  COMMENT 'Timestamp of last ID card PDF generation';

-- ============================================================
-- Optional: Backfill Photo_Uploaded_At for students who already
-- have a Photo value in the database (set to current time as
-- an approximation). Uncomment if desired.
-- ============================================================
-- UPDATE studentdata
--   SET Photo_Uploaded_At = NOW()
--   WHERE Photo IS NOT NULL AND TRIM(Photo) != '';
