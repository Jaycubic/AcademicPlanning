# OCR-PHASE 1 — Database Migration
## MasterClass Payment Screenshot + OCR + Drive Backup (addendum to the original 4-phase project)

**Owner:** You — run this directly against the live database, same as the original Phase 1.
**Depends on:** The original 4-phase MasterClass project, already fully built and running.
**Delivers to:** Phases 2–6, all of which assume these tables/columns already exist.

---

## 0. What This Sub-Project Adds

The original 4-phase MasterClass project is fully built and running (confirmed). This is an
**addendum**: replace manual UTR entry with a payment-screenshot upload, backed by a fast
synchronous image-quality gate, fully asynchronous OCR extraction, and a fully asynchronous
Google Drive backup of every screenshot — none of which may add latency to the student-facing
submit flow.

### 0.1 Final decisions (settled — build against these, no more open questions)

1. **No student confirmation of the extracted UTR, ever.** The screenshot itself is the
   evidence of record. If OCR fails to read a UTR, that's acceptable — the registration is
   still valid because the image is stored. The manual `transaction_id` text field is
   **removed from the form entirely.**
2. **Two-speed pipeline:**
   - **Synchronous (blocks the student for a fraction of a second):** a small, deterministic
     **image-quality gate** — dimensions, blur/sharpness, brightness, contrast, format/size.
     Bad image → rejected immediately, student retakes/reselects. Good image → registration
     proceeds instantly. This is the *only* thing allowed to run in the request path.
   - **Asynchronous (student never waits for this):** Tesseract OCR + regex UTR extraction,
     and a Google Drive backup upload of the screenshot. Both run in a separate background
     worker process, entirely decoupled from the registration request.
3. **No Python.** Everything — quality gate, OCR pipeline, and the Google Drive upload — is
   implemented in Rust, inside/alongside the existing `rust-masterclass-service` codebase, to
   avoid adding an unrelated tech stack for a once-per-term feature.
4. **Tier 1 OCR stack confirmed:** pure-Rust `image` + `imageproc` for preprocessing, shell
   out to the installed `tesseract` CLI binary, regex for extraction. No OpenCV bindings.
5. **Background work runs in a separate OS process**, not just a `tokio::spawn` inside the
   request-serving binary — so an in-flight OCR/Drive job survives a deploy/restart of the
   main API service. This is a new binary, **`rust-masterclass-worker`**, in the same Cargo
   project, sharing the existing `db.rs`/`config.rs`/`models` code as a library, deployed as
   its own systemd service (same pattern as `deploy/rust-masterclass-service.service`).
6. **Google Drive upload replicates the OAuth pattern already proven in
   `server/controllers/importAnnexureController.js`:** a refresh token is stored in
   `app.users` for a specific service account email (already scoped with
   `https://www.googleapis.com/auth/drive`, per the consent screen you shared — no new OAuth
   setup needed). The Rust worker reads that same table directly (same Postgres DB), exchanges
   the refresh token for an access token via Google's OAuth2 token endpoint, and uploads via
   the Drive v3 REST API using `reqwest` — no official Google SDK needed for this one call.
7. **Google Drive concurrency is bounded with a semaphore** (`tokio::sync::Semaphore`,
   default 3 concurrent uploads, configurable) so a burst of registrations can't hit Drive's
   per-minute rate limits — this was explicitly requested and is a real risk without it,
   since registrations can burst around a MasterClass event's payment deadline.
8. **Target Drive folder:** `SportsMasterClassPaymentScreenShot`
   (`GOOGLE_DRIVE_FOLDER_ID=19Ol4Z4ebyUF-V9Y9WpMG-2XWVjcucmXe`). File naming:
   `{stu_num}-{sanitized_student_name}.{ext}`.
9. **UTR uniqueness can no longer be enforced at registration time**, since the UTR isn't
   known until the background worker reads it — the database `transaction_id` column becomes
   **nullable**, and the worker itself is responsible for the duplicate check before writing
   a successfully-extracted UTR back onto the registration (see Phase 4).

### 0.2 New request/response flow (replaces the old UTR-entry step)

```
1. Student picks/takes a screenshot in the portal.
2. POST /api/masterclass/upload-screenshot  (multipart, ~200-400ms target)
   → decode, downscale for analysis, run the 4 quality checks (§ Phase 2)
   → FAIL: friendly reason, no file kept, student retakes
   → PASS: file staged to disk, screenshot_ref returned
3. Student taps confirm (no UTR shown, no UTR to check — just "Submit Registration").
4. POST /api/masterclass/register  { ...existing fields, screenshot_ref }   (fast, no OCR/Drive)
   → registration row created, transaction_id = NULL
   → sports_masterclass_payment_processing row created, both pipelines PENDING
   → 201 Created returned to student immediately
5. (fully decoupled, student already done) rust-masterclass-worker:
   a. OCR loop picks up PENDING rows → Tesseract → regex → writes extracted_utr back
      onto both the processing row and (if unique) the registration's transaction_id.
   b. Drive loop picks up PENDING rows → uploads screenshot → writes back the Drive file
      id/URL, bounded by the semaphore.
```

### 0.X UI preservation rule — applies to every phase that touches `src/`

The frontend has already been hand-tuned since the original 4-phase spec (layout, spacing,
copy, component structure have all been slightly adjusted by hand). **Every frontend change
in this sub-project must be a minimal, surgical patch, never a rewrite or restructure.**
Concretely:
- Do not regenerate a page/component from scratch. Open the existing file, find the exact
  element(s) the spec below describes, and change only those.
- Do not change layout structure, spacing, Chakra `<Box>`/`<Stack>` nesting, class names, or
  copy that isn't explicitly called out below.
- Where a spec below says "remove the UTR field," remove exactly that field and its directly
  associated validation/state — leave every sibling element, wrapper, and style untouched.
- If something described below doesn't match what's actually in the current file (because it
  was hand-modified since this spec was written), adapt the change to fit the existing
  structure rather than forcing the file to match this document — this document describes
  *intent and contract*, the existing UI's current shape is the source of truth for *how* to
  express it.
- When new UI elements are genuinely new (e.g. the screenshot upload control, the admin
  retry buttons in Phase 6), match them to the visual language already present on the same
  page/screen (same color tokens, same button/card components already in use there) rather
  than introducing new styling patterns.

### 0.3 New/changed files across this sub-project (map of what each phase touches)

```
AcademicPlanning/rust-masterclass-service/
├── Cargo.toml                          # Phase 2 (imageproc, uuid), Phase 5 (reqwest)
├── src/
│   ├── main.rs                         # Phase 2/3 (new routes, raised payload limit)
│   ├── quality.rs                      # Phase 2 (new — quality-gate logic)
│   ├── ocr.rs                          # Phase 4 (new — Tesseract pipeline + regex)
│   ├── drive.rs                        # Phase 5 (new — Google OAuth + Drive upload)
│   ├── handlers/
│   │   ├── upload_screenshot.rs        # Phase 2 (new)
│   │   └── register.rs                 # Phase 3 (rewritten — drop transaction_id input)
│   └── bin/
│       └── worker.rs                   # Phase 4 (new binary — OCR loop), Phase 5 (+ Drive loop)
└── deploy/
    └── rust-masterclass-worker.service # Phase 4 (new)

server/scripts/sql/
└── 2026_sports_masterclass_ocr_pipeline.sql   # Phase 1

src/pages/MasterClassRegistration.jsx    # Phase 3 (remove UTR field/step, add screenshot step)
src/pages/SportsMasterClassDashboard.jsx # Phase 6 (processing status, retry actions)
server/controllers/sportsAttendanceController.js  # Phase 6 (export columns)
server/controllers/sportsMasterClassRegistrationController.js # Phase 6 (retry endpoints)
```
## 1. Phase 1 — Database Migration

**Goal:** relax the schema to support a nullable, OCR-populated `transaction_id`, and add the
new companion table that tracks the two independent background pipelines (OCR + Drive
upload) per registration. Pure SQL, run directly by you, exactly like the original Phase 1.

### 1.1 Relax `app.sports_masterclass_registrations`

```sql
-- transaction_id is no longer collected from the student at submit time —
-- it's populated later (best-effort) by the OCR worker. Must become nullable.
ALTER TABLE app.sports_masterclass_registrations
    ALTER COLUMN transaction_id DROP NOT NULL;

-- Replace the old CHECK (which implicitly required a value) with one that
-- allows NULL but still enforces the 12-digit format whenever a value IS present.
ALTER TABLE app.sports_masterclass_registrations
    DROP CONSTRAINT IF EXISTS chk_masterclass_reg_utr_format;

ALTER TABLE app.sports_masterclass_registrations
    ADD CONSTRAINT chk_masterclass_reg_utr_format
        CHECK (transaction_id IS NULL OR transaction_id ~ '^[0-9]{12}$');

-- uq_masterclass_reg_transaction_id already allows multiple NULLs under
-- Postgres UNIQUE semantics — no change needed there. Confirm it still exists:
--   \d app.sports_masterclass_registrations   (look for the unique constraint)

-- Local (pre-Drive) path to the saved screenshot — always populated at
-- registration time now, since a screenshot is mandatory to submit at all.
ALTER TABLE app.sports_masterclass_registrations
    ADD COLUMN IF NOT EXISTS payment_screenshot_path character varying(255);
```

### 1.2 New table: `app.sports_masterclass_payment_processing`

One row per registration (1:1), created at registration time, updated independently by the
two background loops.

```sql
CREATE TABLE IF NOT EXISTS app.sports_masterclass_payment_processing
(
    id integer NOT NULL GENERATED BY DEFAULT AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 2147483647 CACHE 1 ),
    registration_id integer NOT NULL,

    -- Screenshot + the synchronous quality-gate result (kept for audit)
    screenshot_path character varying(255) COLLATE pg_catalog."default" NOT NULL,
    screenshot_original_filename character varying(255) COLLATE pg_catalog."default",
    image_width integer,
    image_height integer,
    file_size_bytes integer,
    brightness_score numeric(6,2),
    contrast_score numeric(6,2),
    sharpness_score numeric(10,2),
    quality_passed boolean NOT NULL DEFAULT true,
    quality_checked_at timestamp with time zone,

    -- OCR pipeline state (Phase 4)
    ocr_status character varying(20) COLLATE pg_catalog."default" NOT NULL DEFAULT 'PENDING',
    ocr_attempts integer NOT NULL DEFAULT 0,
    ocr_last_error text COLLATE pg_catalog."default",
    extracted_utr character varying(12) COLLATE pg_catalog."default",
    ocr_confidence character varying(10) COLLATE pg_catalog."default",
    ocr_raw_text text COLLATE pg_catalog."default",
    ocr_matched_label character varying(50) COLLATE pg_catalog."default",
    ocr_completed_at timestamp with time zone,

    -- Google Drive backup pipeline state (Phase 5)
    drive_upload_status character varying(20) COLLATE pg_catalog."default" NOT NULL DEFAULT 'PENDING',
    drive_attempts integer NOT NULL DEFAULT 0,
    drive_last_error text COLLATE pg_catalog."default",
    google_drive_file_id character varying(100) COLLATE pg_catalog."default",
    google_drive_file_url character varying(255) COLLATE pg_catalog."default",
    drive_uploaded_at timestamp with time zone,

    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT sports_masterclass_payment_processing_pkey PRIMARY KEY (id),
    CONSTRAINT fk_masterclass_payproc_registration FOREIGN KEY (registration_id)
        REFERENCES app.sports_masterclass_registrations (id) ON DELETE CASCADE,
    CONSTRAINT uq_masterclass_payproc_registration UNIQUE (registration_id),
    CONSTRAINT chk_masterclass_ocr_status
        CHECK (ocr_status IN ('PENDING','PROCESSING','COMPLETED','FAILED','DUPLICATE_FLAGGED')),
    CONSTRAINT chk_masterclass_drive_status
        CHECK (drive_upload_status IN ('PENDING','PROCESSING','COMPLETED','FAILED'))
)
TABLESPACE pg_default;

ALTER TABLE IF EXISTS app.sports_masterclass_payment_processing OWNER to jofrey;

CREATE INDEX IF NOT EXISTS ix_masterclass_payproc_registration_id
    ON app.sports_masterclass_payment_processing USING btree (registration_id ASC NULLS LAST)
    WITH (fillfactor=100, deduplicate_items=True) TABLESPACE pg_default;

-- The two worker loops each poll on their own status column — index both.
CREATE INDEX IF NOT EXISTS ix_masterclass_payproc_ocr_status
    ON app.sports_masterclass_payment_processing USING btree (ocr_status COLLATE pg_catalog."default" ASC NULLS LAST)
    WITH (fillfactor=100, deduplicate_items=True) TABLESPACE pg_default;

CREATE INDEX IF NOT EXISTS ix_masterclass_payproc_drive_status
    ON app.sports_masterclass_payment_processing USING btree (drive_upload_status COLLATE pg_catalog."default" ASC NULLS LAST)
    WITH (fillfactor=100, deduplicate_items=True) TABLESPACE pg_default;
```

`ocr_confidence` is deliberately a short string (`HIGH` / `MEDIUM` / `LOW`), not a numeric
score — Tesseract's own per-word confidence numbers aren't reliable enough on receipt crops
to be worth presenting as false precision; Phase 4's extraction logic derives a simple
tiered confidence instead (label-anchored single match = HIGH, fallback single match =
MEDIUM, ambiguous/none = the row goes to `FAILED` rather than guessing — see Phase 4).

`DUPLICATE_FLAGGED` is a distinct terminal `ocr_status`: the worker successfully read a UTR,
but it already belongs to a different registration, so it's deliberately **not** written
onto `sports_masterclass_registrations.transaction_id` (the unique constraint would reject
it anyway) — it's surfaced to admin instead (Phase 6) for manual review.

### 1.3 Definition of done for Phase 1 (this sub-project)
- Migration runs clean on the already-live database (additive/relaxing only — nothing in
  the original 4-phase schema is dropped or renamed).
- Inserting a registration row with `transaction_id = NULL` succeeds.
- Inserting two registration rows both with `transaction_id = NULL` succeeds (confirms
  Postgres's multiple-NULLs-allowed-under-UNIQUE behavior, which the new flow depends on).
- Inserting into `sports_masterclass_payment_processing` twice for the same
  `registration_id` correctly fails on `uq_masterclass_payproc_registration`.
