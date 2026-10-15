> **Before you start:** read `00_README_START_HERE.md` (rules R1–R6, assumptions A1–A5, architecture). SQL for this project is in `../WORKFLOW_MIGRATIONS.sql`.
> [← PHASE_09.md](PHASE_09.md) · [PHASE_11.md →](PHASE_11.md)

# Phase 10 — ElectivesSelection import (Google Sheet tab + Excel fallback)
**Goal:** load the students' own elective choices safely: stage → validate → preview → commit.
**Backend (create)**
- `server/service/planning/electives/electiveSheetReader.js` — copy the auth/refresh-token/`sheets.spreadsheets.values.get` pattern from `controllers/importNegativeCourseController.js` (same spreadsheet id `1xEXmdzQXYjnxtqgs8hmmcw6o_RNZWdaKkh3w8FUSINI`, range `ElectivesSelection!A:Z`). **Do not hard-code the user email in new code:** read it from `process.env.GOOGLE_IMPORT_USER_EMAIL` with the old address as fallback and log which is used. Required headers: `Student Id`, `Batch`, `Elective Choosen` (accept `Elective Chosen`), `Credits`, `Academic Year`, `Semester`, `Year`; case/space-insensitive header map; report missing headers precisely.
- `electiveXlsxReader.js` — same columns from an uploaded `.xlsx` (`multer` memory storage; check how `excelImportController.js` does it) for when Google is unavailable.
- `electiveImportService.js`:
  1. `stage(cycleId, rows, source, user)` → creates `plan_elective_import(STAGED)` + `plan_elective_selection` rows (raw JSON kept).
  2. **Validate each row** → `row_status`: `NO_STUDENT` (not in `studentsmajorminor`), `INVALID` (blank/`credits` not numeric), `NOT_ELIGIBLE` (no `ELIGIBLE`/`SELECTED` allocation row for that student+course+semester), `COURSE_DROPPED` (decision DROPPED/FROZEN), `NEGATIVE_CONFLICT` (R4 against the student's ALLOCATED/SELECTED/FORCED set **and other rows in the same import**), `DUPLICATE` (same student+course twice), else `MATCHED`. Normalise codes (upper/trim), `semester` via `normalizeSemester`, academic year must equal the cycle's Annexure AY.
  3. `preview(importId)` → counts by status + sample rows per status.
  4. `commit(importId, user, {includeStatuses:['MATCHED']})` → in one transaction sets matched allocation rows to `SELECTED` (`selection_id`, `locked=true`), marks selection `applied`, marks import `COMMITTED`, `bumpVersion('ELECTIVES')`. Re-import for the same scope: prior committed selections for the rows in the new file are first reverted to `ELIGIBLE` (unless the row is `FORCED`), then re-applied — so files can be re-run idempotently.
  5. `discard(importId)`.
- Routes: `POST /cycles/:id/electives/import/sheet`, `POST /…/import/upload`, `GET /…/import/:importId`, `GET /…/import/:importId/rows?status=`, `POST /…/import/:importId/commit`, `POST /…/import/:importId/discard`.
- Export: the staged rows with status and message (admins fix the sheet and re-pull).
**Frontend** `components/planning/workflow/electives/ImportWizard.jsx` (inside the Selections tab): choose *Google Sheet* or *Upload*, results table grouped by status with counts, per-status download, **Commit matched rows** button with confirmation (shows how many seats will change).
**Tests:** header mapping incl. misspelt "Elective Choosen", each row_status, intra-file conflict, idempotent re-import, commit leaves FORCED rows alone.
**Handover to user:** make sure the Google sheet tab is named exactly `ElectivesSelection` and the column headers match; confirm the sheet's refresh-token user.
**Done when:** a file with all status types yields the right counts; commit then re-commit changes nothing.
