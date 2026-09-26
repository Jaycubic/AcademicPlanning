# OCR-PHASE 6 — Admin Integration
## MasterClass Payment Screenshot + OCR + Drive Backup

**Depends on:** All of OCR-Phases 1–5 complete and running.
**Delivers:** The finished, visible half of this sub-project — everything before this phase
is invisible background machinery; this is where admin actually sees and acts on it.

> **Read §0.X (UI preservation rule) before touching `SportsMasterClassDashboard.jsx` — add
> the described columns/badges/buttons to the existing table, do not rebuild the screen.**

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
## 6. Phase 6 — Admin Integration

**Goal:** surface the OCR/Drive pipeline state to admin — status badges, the extracted UTR
(or lack of one), the Drive link, and manual retry actions — without redesigning the
registration dashboard that already exists. **Read §0.X (UI preservation rule) before
touching `SportsMasterClassDashboard.jsx`** — this phase adds columns/badges/buttons to an
existing table, it does not rebuild the screen.

### 6.1 New admin API endpoints (`sportsMasterClassRegistrationController.js`)

| Method | Route | Purpose |
|---|---|---|
| `GET` | `/api/sports-masterclass-registrations/:id/processing` | Full `sports_masterclass_payment_processing` row for one registration (status, extracted UTR, confidence, raw OCR text, Drive link) — used to populate a detail drawer/modal |
| `POST` | `/api/sports-masterclass-registrations/:id/retry-ocr` | Reset that row's `ocr_status='PENDING', ocr_attempts=0, ocr_last_error=NULL` — picked up by the worker on its next poll, no other side effects |
| `POST` | `/api/sports-masterclass-registrations/:id/retry-drive-upload` | Same, for `drive_upload_status` |
| `GET` | `/api/sports-masterclass-registrations?needs_review=true` | Extends the **existing** list endpoint with one new optional filter — `WHERE ocr_status IN ('FAILED','DUPLICATE_FLAGGED')` — do not add a separate new endpoint for this, it's one more query param on the list you already have |

Response shape for `.../processing`:
```json
{
  "registration_id": 481,
  "screenshot_path": "/masterclass-payments/481.jpg",
  "quality_passed": true,
  "ocr_status": "COMPLETED",
  "extracted_utr": "900377772692",
  "ocr_confidence": "HIGH",
  "ocr_matched_label": "UTR",
  "ocr_raw_text": "Paid to RUSHIL GUPTA ...",
  "ocr_attempts": 1,
  "drive_upload_status": "COMPLETED",
  "google_drive_file_id": "1AbCdEfGhIjKlMnOp",
  "google_drive_file_url": "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view",
  "drive_attempts": 1
}
```

### 6.2 Dashboard changes — `src/pages/SportsMasterClassDashboard.jsx`

Locate the existing registrations table (from the original Phase 4/Integration work — it
already lists registrations per event with search/filter). Add, without touching anything
else about its structure:

- **Two new columns**, placed after whatever column currently shows `boosted_sport_course`:
  - **"Payment Proof"** — a small status badge using colors consistent with whatever badge
    palette this table already uses elsewhere (if it already has, say, green/gray/orange
    badges for something else, reuse that exact component/color set, don't invent a new
    one): `COMPLETED` → green "Verified", `FAILED` → orange "Needs Review", `PENDING`/
    `PROCESSING` → gray "Processing…", `DUPLICATE_FLAGGED` → red "Duplicate UTR". Clicking
    the badge opens a detail drawer/modal (reuse whatever modal pattern this dashboard
    already uses for other row-detail views) showing the full `.../processing` response —
    screenshot thumbnail (linking to the local `screenshot_path`), extracted UTR, confidence,
    raw OCR text, and the Drive link if uploaded.
  - **"Backup"** — a small second badge for `drive_upload_status` alone (`COMPLETED` → a
    Drive icon linking to `google_drive_file_url`; anything else → a muted "pending" icon).
- **Two new buttons inside the detail drawer/modal** (not in the table row itself — keep the
  row compact): "Retry OCR" and "Retry Drive Upload," calling the two `POST .../retry-*`
  endpoints, disabled while a retry is in flight, with a small success toast on completion
  (match whatever toast/notification pattern is already used elsewhere in this admin UI).
- **One new filter chip** next to whatever filter controls already exist above the table:
  "Needs Review" — toggles the `needs_review=true` query param from §6.1. Style it the same
  way the existing filter chips on this page are already styled.

Nothing else on this page changes. Do not touch the event-selector, the batch/search filters,
the summary cards, or the table's existing columns.

### 6.3 Excel export changes — `sportsAttendanceController.js`

Extend the `MasterClassAttendance` tab (added in the original 4-phase Phase 4/Integration
work) with three more columns at the end of the existing header row — do not reorder or
remove any existing column: `Extracted UTR`, `OCR Status`, `Screenshot (Drive Link)`. Source
these via a `LEFT JOIN` from `sports_masterclass_registrations` to
`sports_masterclass_payment_processing` on `registration_id`, added onto the query that tab
already builds — no new worksheet needed for this part.

Extend the `MasterClassPaymentReconciliation` tab (also from the original Phase 4) the same
way: add an `OCR-Verified Count` and `Needs Review Count` column to the existing per-QR-
account summary rows, computed with a `COUNT(*) FILTER (WHERE ocr_status = 'COMPLETED')` /
`COUNT(*) FILTER (WHERE ocr_status IN ('FAILED','DUPLICATE_FLAGGED'))` against the same
join — gives finance a one-glance sense of how much of each account's reconciliation total
is OCR-confirmed versus needing a manual screenshot check.

### 6.4 Definition of done for Phase 6
- The registrations table shows correct, live-updating status badges as the background
  worker processes rows (refresh the page after a job completes and see the badge change
  from gray to green/orange without any other part of the table changing).
- Clicking a "Needs Review" badge opens the detail view and shows the actual OCR raw text,
  so admin can visually cross-check the screenshot even when extraction failed.
- Retry buttons correctly reset the row and the worker picks it up on its next poll (confirm
  via the `updated_at` timestamp on `sports_masterclass_payment_processing` changing).
- Both Excel export tabs include the new columns with correct data, and every other existing
  column/tab in both exports is byte-for-byte unchanged from before this sub-project.
- Full regression pass on `SportsMasterClassDashboard.jsx` confirming the pre-existing
  event filters, batch filters, and summary cards all still behave exactly as before — this
  phase should be invisible to anyone not looking at the two new columns.
