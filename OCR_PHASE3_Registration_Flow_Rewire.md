# OCR-PHASE 3 — Registration Flow Rewire (backend + frontend)
## MasterClass Payment Screenshot + OCR + Drive Backup

**Depends on:** OCR-Phase 1 (schema), OCR-Phase 2 (quality-gate endpoint).
**Delivers to:** OCR-Phase 4 and 5, which pick up the `PENDING` rows this phase creates.

> **Read §0.X (UI preservation rule) before touching any `.jsx` file in this phase — the
> current UI has been hand-tuned since the original spec and must not be redesigned, only
> patched.**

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
## 3. Phase 3 — Registration Flow Rewire (backend + frontend)

**Goal:** remove the manual UTR field and any confirmation step from the registration flow;
wire the already-quality-checked screenshot into `/register`; make registration itself
instant (no OCR, no Drive — those are Phase 4/5's job, entirely after this call returns).

### 3.1 `POST /api/masterclass/register` — request contract change

**Removed:** `transaction_id` — no longer part of the request at all.
**Added:** `screenshot_ref` (string, required) — the value returned by Phase 2's
`upload-screenshot` call.

```json
{
  "stu_num": "2023001234",
  "event_uid": "MCE-T2-00001",
  "boosted_sport_course": "SPVB101-PUTERM1A-2026/27S1-Volleyball",
  "qr_code_id": 2,
  "screenshot_ref": "6f2e9b3a-1c4d-4e2a-9b7a-8f0d2c1a5e6b.jpg"
}
```

### 3.2 `register.rs` changes

- Delete the `UTR_REGEX` constant, the UTR format check (old step 2), and the duplicate-UTR
  check (old step 5) — there's no UTR yet at this point, so none of that logic applies
  anymore. It moves to Phase 4's worker, operating on the *extracted* UTR instead.
- New step, right after the registration-window/event/duplicate-registration checks
  (everything else in the existing handler is unchanged): resolve `screenshot_ref` to a path
  under `SCREENSHOT_STAGING_DIR`, confirm the file exists (`404`/`BadRequest` with a clear
  "Your screenshot session expired — please upload it again" message if not — this covers
  the case where staging cleanup already swept it, or the student waited too long).
- On successful insert of the registration row (same `INSERT ... RETURNING` as before, minus
  `transaction_id` from the column list, plus `payment_screenshot_path`):
  1. Move the file from staging to permanent storage:
     `{SCREENSHOT_PERMANENT_DIR}/{registration_id}.{ext}` (renaming to the registration ID
     now that one exists gives a stable, collision-free, self-describing filename).
  2. Insert the `sports_masterclass_payment_processing` row: `registration_id`,
     `screenshot_path` (the new permanent path), the quality-check numbers (re-derive
     width/height/file size trivially from the moved file — cheap, no need to persist them
     from Phase 2's response), `ocr_status = 'PENDING'`, `drive_upload_status = 'PENDING'`.
  3. Return `201 Created` to the student — **at this point the student's part is
     completely done.** Nothing in the response mentions a UTR, OCR, or Drive; those are
     invisible background mechanics from the student's point of view.

```json
// 201 response — no transaction_id, no OCR/Drive status shown to the student at all
{
  "id": 481,
  "event_uid": "MCE-T2-00001",
  "stu_num": "2023001234",
  "student_name": "Jane Doe",
  "batch": "2023-2027",
  "boosted_sport_course": "SPVB101-PUTERM1A-2026/27S1-Volleyball",
  "qr_account_name": "Rushil Gupta",
  "fee_charged": 200.0,
  "is_emergency_registration": false,
  "submitted_at": "2026-11-14T10:32:00Z"
}
```

### 3.3 Frontend — `src/pages/MasterClassRegistration.jsx`

**Read §0.X (UI preservation rule) before touching this file.** You have already hand-tuned
this page since it was first built — the instructions below describe *what* must change in
terms of data/behavior, not a layout to re-implement. Locate the existing UTR field and
Step-3 markup in the file as it stands today and patch it in place.

- **Remove exactly:** the UTR `<Input>` (or equivalent) element, its `useState` for the
  value, its regex/validation logic (`inputMode="numeric"`, the 12-digit live-check, the
  green-check/red-X indicator), and whatever copy says something like "confirm your
  transaction ID." Remove nothing else in Step 3 — the QR image block, the "Pay with UPI
  App" deep-link button, and the fee display all stay exactly where and how they already are.
- **Add, in the space the UTR field occupied:** a screenshot upload control. If
  `PhotoUpload.jsx` already has a working camera/gallery file-input pattern (`<input
  type="file" accept="image/*" capture="environment">` plus whatever wrapper component it
  uses), reuse that exact pattern/component rather than building a new one — visual and
  behavioral consistency with the one other file-upload flow already in this codebase
  matters more here than any specific new design.
- **New local state needed:** `screenshotFile`, `screenshotRef` (from the upload response),
  `qualityCheckStatus` (`idle | checking | passed | failed`), `qualityFailReasons` (string[]).
  Name these however fits the existing state-naming convention already used elsewhere in
  this file — the names above are descriptive, not prescriptive.
- **On file selection:** immediately build a `FormData` with the file, call
  `masterClassPortalService.uploadScreenshot(formData)` (new method, §3.4), set
  `qualityCheckStatus = 'checking'`, show the same lightweight inline spinner pattern already
  used elsewhere in this file for other async steps (don't introduce a new spinner
  component if one is already in use here).
- **On quality failure (400 response):** set `qualityCheckStatus = 'failed'`, render
  `qualityFailReasons` as a short, plain list right under the upload control (reuse whatever
  inline-error/alert styling this file already uses elsewhere — e.g. if there's an existing
  red-bordered `<Alert status="error">` pattern in this file, use that one, don't invent a
  second error-display style). Let the student pick a new file and retry — no cap on retries.
- **On quality success (200 response):** set `qualityCheckStatus = 'passed'` and
  `screenshotRef` from the response. The existing "Submit Registration" button's disabled
  condition changes from *"UTR is valid"* to *"`qualityCheckStatus === 'passed'`"* — same
  button, same position, same styling, just a different enabling condition.
- **On submit:** the existing `/register` call's request body changes — drop
  `transaction_id`, add `screenshot_ref: screenshotRef`. Nothing else about the submit
  handler (loading state, error handling, navigation to the Done step) changes.
- **Step indicator label:** if the existing indicator currently reads "Pay & Confirm" (or
  similar), update just that string to "Upload Payment Screenshot" — do not touch the
  indicator component's structure, styling, or the other step labels.

### 3.4 Node proxy — `masterClassPortalController.js` / `rustMasterClassProxy.js`

Add a forwarding function for the new endpoint, following the exact multipart pattern
already proven by `rustPhotoProxy.js`'s `uploadPhoto()` (§ discussed earlier — same
`uploadClient` with the larger timeout/body-size axios instance, same `formData.getHeaders()`
passthrough):

```js
/** POST /api/masterclass/upload-screenshot — forward multipart to Rust */
async function uploadScreenshot(formData, clientIp) {
  try {
    const res = await uploadClient.post('/upload-screenshot', formData, {
      headers: { ...formData.getHeaders(), 'x-forwarded-for': clientIp },
    });
    return res.data;
  } catch (err) { handleError(err); }
}
```

### 3.5 Definition of done for Phase 3
- A student can complete the entire form end-to-end without ever seeing a UTR field.
- Registering with a valid `screenshot_ref` succeeds and returns instantly (no perceptible
  delay beyond normal API latency — confirm the response does **not** wait on OCR or Drive
  by checking the timing in logs: the handler should return well before either background
  loop has even picked the row up).
- Registering with a missing/expired `screenshot_ref` fails with the specific friendly
  message, not a generic 500.
- After a successful registration, `sports_masterclass_payment_processing` has exactly one
  row for it, both statuses `PENDING`, and the screenshot file exists at the returned
  permanent path (not still in staging).
