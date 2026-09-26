# OCR-PHASE 4 — Background OCR Worker
## MasterClass Payment Screenshot + OCR + Drive Backup

**Depends on:** OCR-Phase 1 (schema), OCR-Phase 3 (rows to process actually exist).
**Delivers to:** OCR-Phase 6 (the statuses/data this phase writes are what the admin UI
displays).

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
## 4. Phase 4 — Background OCR Worker

**Goal:** a new, independently-deployed process that turns `PENDING` rows in
`sports_masterclass_payment_processing` into extracted UTRs, without the student or the main
API process ever waiting on it.

### 4.1 New binary: `rust-masterclass-worker`

```toml
# Cargo.toml
[[bin]]
name = "rust-masterclass-service"
path = "src/main.rs"

[[bin]]
name = "rust-masterclass-worker"
path = "src/bin/worker.rs"
```

`src/bin/worker.rs` reuses `config.rs`, `db.rs`, and `models` as library code (add a small
`lib.rs` if one doesn't already exist, re-exporting those modules, so both binaries can
`use rust_masterclass_service::{config, db};`). The worker is its own systemd unit,
`deploy/rust-masterclass-worker.service`, same shape as the existing service file but a
different `ExecStart` binary and no port to bind (it makes no HTTP calls in this phase).

### 4.2 OCR loop (`src/ocr.rs` + the loop driver in `worker.rs`)

```rust
loop {
    let jobs = sqlx::query_as::<_, OcrJob>(
        r#"
        SELECT registration_id, screenshot_path
        FROM app.sports_masterclass_payment_processing
        WHERE ocr_status = 'PENDING' AND ocr_attempts < $1
        ORDER BY created_at ASC
        LIMIT 10
        FOR UPDATE SKIP LOCKED
        "#
    )
    .bind(MAX_OCR_ATTEMPTS)
    .fetch_all(&pool).await?;

    for job in jobs {
        mark_processing(&pool, job.registration_id).await?;
        let outcome = tokio::task::spawn_blocking(move || run_ocr_pipeline(&job.screenshot_path)).await?;
        apply_outcome(&pool, job.registration_id, outcome).await?;
    }

    tokio::time::sleep(Duration::from_secs(cfg.ocr_poll_interval_secs)).await;
}
```

`FOR UPDATE SKIP LOCKED` is defensive: it means you could later run more than one worker
instance for throughput without two instances racing on the same row — not needed at this
feature's volume, but free to include and correct to have.

`spawn_blocking` matters: `Command::output()` for the `tesseract` subprocess and the
`image`/`imageproc` preprocessing are both CPU/blocking work — keep them off the async
executor's worker threads.

### 4.3 The OCR pipeline itself (`run_ocr_pipeline`)

1. **Load** the full-resolution image from `screenshot_path` (the permanent copy, not
   Phase 2's downscaled analysis copy).
2. **Dark-mode detection:** compute mean luminance; if below a threshold (e.g. <100),
   **invert** the image before anything else — Tesseract is tuned for dark text on light
   backgrounds, and UPI receipts (as your sample showed) are frequently the opposite.
3. **Preprocess:** grayscale → mild contrast stretch → upscale if the shorter side is under
   ~1000px (Tesseract does noticeably better on higher-resolution text) using
   `image::imageops::resize` with `Lanczos3`.
4. **Write** the processed image to a temp PNG (`std::env::temp_dir()`, unique filename,
   deleted after this function returns — use a `tempfile`-style guard or an explicit
   `remove_file` in all exit paths, including error paths).
5. **Shell out:**
   ```rust
   let output = std::process::Command::new("tesseract")
       .arg(&temp_png_path)
       .arg("stdout")
       .arg("--psm").arg("6")     // "uniform block of text" — good default for receipt cards
       .output()?;
   let text = String::from_utf8_lossy(&output.stdout).to_string();
   ```
6. **Extract via regex** (`src/ocr.rs`, label-anchored first, bounded fallback second — see
   §4.4).
7. **Return** one of: `Extracted { utr, confidence, matched_label, raw_text }`,
   `NotFound { raw_text }` (ran fine, no usable UTR — still store `raw_text` for the admin
   review screen in Phase 6), or `PipelineError { message }` (tesseract missing/crashed,
   file unreadable, etc. — this one increments `ocr_attempts` for retry; the other two are
   terminal outcomes on the first attempt, since retrying won't produce different OCR text
   from the same unchanged image).

### 4.4 Regex extraction rules (`src/ocr.rs`)

```rust
// Label-anchored: look for one of these labels, then the next 12-digit run within
// a short character window after it (handles OCR line-break noise between label and value).
static LABEL_PATTERN: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)(UTR|UPI\s*Ref\s*No\.?|RRN|Ref\s*ID)\D{0,20}(\d{12})").unwrap()
});

// Fallback: any standalone 12-digit run, only used if the label search finds nothing.
static STANDALONE_PATTERN: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\b(\d{12})\b").unwrap()
});
```

Decision tree:
- Label pattern matches **exactly once** → `Extracted`, confidence `HIGH`.
- Label pattern doesn't match at all, standalone pattern matches **exactly once** →
  `Extracted`, confidence `MEDIUM`.
- Label pattern matches more than once, OR standalone pattern (with no label match) matches
  more than once → `NotFound` — **do not guess between multiple candidates.** A masked
  account number, a phone number, or the amount could all coincidentally be 12 digits;
  picking wrong silently corrupts the record, and this is exactly the ambiguity case flagged
  in the original design discussion. Flag it for admin review instead (Phase 6 surfaces
  `raw_text` so admin can read the actual screenshot themselves).
- Neither pattern matches at all → `NotFound`.

### 4.5 Applying the outcome (`apply_outcome`)

```
Extracted { utr, confidence, matched_label, raw_text }:
    duplicate = EXISTS(SELECT 1 FROM sports_masterclass_registrations
                        WHERE transaction_id = utr AND id <> registration_id)
    IF duplicate:
        UPDATE payment_processing SET ocr_status='DUPLICATE_FLAGGED',
            extracted_utr=utr, ocr_confidence=confidence, ocr_raw_text=raw_text,
            ocr_matched_label=matched_label, ocr_completed_at=now()
        -- registrations.transaction_id is left NULL — the unique constraint
        -- would reject the write anyway; this is explicit and logged either way.
    ELSE:
        UPDATE payment_processing SET ocr_status='COMPLETED', extracted_utr=utr, ...
        UPDATE sports_masterclass_registrations SET transaction_id=utr WHERE id=registration_id

NotFound { raw_text }:
    UPDATE payment_processing SET ocr_status='FAILED', ocr_raw_text=raw_text,
        ocr_last_error='No unambiguous UTR found in the image.', ocr_completed_at=now()
    -- registration remains fully valid; the screenshot is the evidence of record
    -- per the confirmed decision in §0.1 — this is not an error state for the
    -- student, only a "needs manual review if reconciliation ever asks" state for admin.

PipelineError { message }:
    UPDATE payment_processing SET ocr_status='PENDING', ocr_attempts = ocr_attempts + 1,
        ocr_last_error=message
    -- picked up again next poll, up to MAX_OCR_ATTEMPTS (default 3), then 'FAILED'.
```

### 4.6 Server prerequisite
`tesseract-ocr` must be installed on the box running the worker (`apt install
tesseract-ocr`) — this is the only new system-level dependency this whole sub-project
introduces, exactly matching the Tier-1 tradeoff discussed earlier (vs. Tier 2's much larger
OpenCV/bindgen footprint).

### 4.7 Definition of done for Phase 4
- Worker runs as its own process, independent of `rust-masterclass-service` — kill the main
  API process and confirm the worker keeps draining the queue.
- Feed it a clean, label-present screenshot (like your sample) → `COMPLETED`, `HIGH`
  confidence, correct UTR, and `sports_masterclass_registrations.transaction_id` populated.
- Feed it a screenshot with no readable UTR (e.g. a random unrelated photo) → `FAILED`,
  registration remains otherwise complete and untouched.
- Feed it two different screenshots that happen to produce the same UTR (simulate by
  reusing one image for two different registrations) → the second one lands as
  `DUPLICATE_FLAGGED`, first one stays `COMPLETED`.
- Confirm the staging-cleanup sweep from Phase 2 §2.4 actually runs and removes stale
  orphaned files.
