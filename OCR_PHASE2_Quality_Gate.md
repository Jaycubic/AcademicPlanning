# OCR-PHASE 2 — Synchronous Image Quality Gate
## MasterClass Payment Screenshot + OCR + Drive Backup

**Depends on:** OCR-Phase 1 (schema).
**Delivers to:** OCR-Phase 3 (the `/register` flow calls this first).

> This is the **only** synchronous piece of the whole sub-project — everything else in
> Phases 4 and 5 runs fully in the background. Keep it that way; do not add anything slow
> to this file's code path.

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
## 2. Phase 2 — Synchronous Image Quality Gate

**Goal:** a fast, deterministic pass/fail check that runs in the request path (the only
thing allowed to), rejecting obviously unusable screenshots before a registration is ever
created. Target latency: **well under 500ms** on a typical phone-screenshot file (1–3MB).

### 2.1 New dependencies

```toml
# Cargo.toml additions
imageproc = "0.24"
uuid = { version = "1", features = ["v4"] }
```

`image` is already a transitive dependency pulled in for later phases — add it explicitly
here too if it isn't already a direct dependency:
```toml
image = { version = "0.25", default-features = false, features = ["jpeg", "png"] }
```

### 2.2 New endpoint: `POST /api/masterclass/upload-screenshot`

Multipart, single field `screenshot`. Raise the payload limit for this route specifically —
`main.rs` currently caps the whole app at 2MB (`web::PayloadConfig::new(2 * 1024 * 1024)`),
which is too small for a real phone screenshot. Scope a larger limit to this one route
rather than raising the global default (keep JSON endpoints tight):

```rust
// main.rs — inside the /api/masterclass scope
.route(
    "/upload-screenshot",
    web::post()
        .to(handlers::upload_screenshot::upload_screenshot)
        .app_data(web::PayloadConfig::new(8 * 1024 * 1024)), // 8MB, this route only
)
```

### 2.3 `src/quality.rs` — the checks

All thresholds are env-configurable (`QUALITY_MIN_WIDTH`, `QUALITY_MIN_HEIGHT`,
`QUALITY_MIN_FILE_SIZE_KB`, `QUALITY_MAX_FILE_SIZE_MB`, `QUALITY_MIN_BRIGHTNESS`,
`QUALITY_MAX_BRIGHTNESS`, `QUALITY_MIN_CONTRAST`, `QUALITY_MIN_SHARPNESS`) with sensible
defaults below — **flag these as needing empirical re-tuning** once you've collected a
couple hundred real student screenshots; the sharpness threshold especially is a starting
point, not a validated number.

| Check | Default | Rationale |
|---|---|---|
| File size | 15KB – 8MB | Below 15KB is almost certainly blank/corrupt; above 8MB is unreasonable for a phone screenshot (catches someone uploading a raw camera photo by mistake) |
| Format | JPEG/PNG/WEBP, verified via `image::guess_format` on the actual bytes (not the filename extension) | Rejects renamed non-image files outright |
| Dimensions | ≥ 480×800 | Below this, it's a thumbnail, not a usable screenshot |
| Brightness | mean luminance 15–240 | Catches near-black (screen off / dark-mode crop cut wrong) and blown-out/near-white captures |
| Contrast | stddev of luminance ≥ 15 | Catches flat/blank images that pass the brightness check but have no real content |
| Sharpness | Laplacian variance ≥ 80 | Catches motion blur / out-of-focus photos of a screen |

```rust
pub struct QualityResult {
    pub passed: bool,
    pub reasons: Vec<String>,          // populated only on failure — shown to the student
    pub width: u32,
    pub height: u32,
    pub file_size_bytes: usize,
    pub brightness: f64,
    pub contrast: f64,
    pub sharpness: f64,
}

pub fn check_quality(bytes: &[u8], cfg: &QualityConfig) -> QualityResult {
    // 1. Format + decode
    let img = match image::load_from_memory(bytes) {
        Ok(i) => i,
        Err(_) => return QualityResult::fail(vec!["That doesn't look like a valid image file.".into()]),
    };

    // 2. File size (checked on the raw bytes, before any decoding work)
    // 3. Dimensions (from the decoded image)
    let (width, height) = (img.width(), img.height());

    // 4. Downscale for fast analysis — full-resolution isn't needed for these
    //    statistical checks, and this is the expensive step to keep cheap.
    let small = img.resize(800, 800, image::imageops::FilterType::Triangle);
    let gray = small.to_luma8();

    // 5. Brightness / contrast — mean and stddev of the grayscale buffer
    let (brightness, contrast) = mean_and_stddev(&gray);

    // 6. Sharpness — 3x3 Laplacian convolution via imageproc, variance of the result.
    //    Low variance = few sharp edges = likely blur.
    let laplacian = imageproc::filter::filter3x3::<_, i16, u8>(
        &gray,
        &[0, 1, 0, 1, -4, 1, 0, 1, 0],
    );
    let sharpness = variance(&laplacian);

    // 7. Evaluate all thresholds, collect every failing reason (not just the first —
    //    show the student everything wrong in one shot, not one-fix-at-a-time).
    // ...
}
```

Response shape:
```json
// PASS (200)
{
  "screenshot_ref": "6f2e9b3a-1c4d-4e2a-9b7a-8f0d2c1a5e6b.jpg",
  "quality_passed": true,
  "checks": { "width": 1080, "height": 2400, "brightness": 128.4, "contrast": 54.2, "sharpness": 312.7, "file_size_kb": 842 }
}

// FAIL (400)
{
  "quality_passed": false,
  "reasons": [
    "This image looks blurry — please retake a clearer screenshot.",
    "This image looks too dark — increase your screen brightness and try again."
  ]
}
```

On pass, write the **original, full-resolution** bytes (not the downscaled analysis copy —
OCR in Phase 4 needs full resolution) to a staging directory:
`{SCREENSHOT_STAGING_DIR}/{uuid}.{ext}`, and return that filename as `screenshot_ref`.

### 2.4 Staging cleanup (small, but don't skip it)

A student who passes the quality gate but abandons the form before submitting leaves an
orphaned file in staging forever. Add a tiny sweep to the Phase 4 worker's startup/loop (no
new component needed — just one more thing the already-running worker does on an interval,
e.g. once per hour): delete any file in `SCREENSHOT_STAGING_DIR` older than 24 hours that
was never referenced by a `payment_screenshot_path` (simplest check: if no row in
`sports_masterclass_registrations` has a `payment_screenshot_path` ending in that filename,
and the file's mtime is >24h old, delete it).

### 2.5 Definition of done for Phase 2
- Uploading a clean, well-lit, sharp phone screenshot (any of the 3 supported formats)
  returns `quality_passed: true` with a `screenshot_ref` and the file appears in staging.
- Uploading a deliberately blurred image, a near-black image, a tiny thumbnail, a non-image
  file (e.g. a renamed PDF), and an oversized file (>8MB) each return `quality_passed: false`
  with a specific, correct reason — verify each check independently, not just the aggregate.
- Round-trip latency for a typical 2MB screenshot is comfortably under 500ms (log and check
  this explicitly — it's the one number in this whole sub-project the student actually
  waits on).
