# OCR-PHASE 5 — Background Google Drive Upload Worker
## MasterClass Payment Screenshot + OCR + Drive Backup

**Depends on:** OCR-Phase 1 (schema), OCR-Phase 3 (rows to process actually exist). Can be
built in parallel with OCR-Phase 4 — the two loops are fully independent of each other.
**Delivers to:** OCR-Phase 6 (the Drive links this phase writes are what the admin UI links
to).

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
## 5. Phase 5 — Background Google Drive Upload Worker

**Goal:** back up every payment screenshot to the shared Drive folder, fully decoupled from
the student's request, with bounded concurrency so a registration burst can't trip Google's
rate limits. This extends the same `rust-masterclass-worker` binary Phase 4 introduced — one
more loop, one more polling target (`drive_upload_status`), same process, same deploy unit.

### 5.1 New dependencies

```toml
# Cargo.toml
reqwest = { version = "0.11", default-features = false, features = ["json", "multipart", "rustls-tls"] }
```
(`rustls-tls` rather than the default `native-tls` avoids pulling in an OpenSSL system
dependency — keeps this consistent with the "avoid heavy C dependencies" preference already
established for the OCR path.)

### 5.2 New env vars (`.env.example`)

```
GOOGLE_CLIENT_ID=              # same value as the Node app's — same Google Cloud project/OAuth app
GOOGLE_CLIENT_SECRET=          # same value as the Node app's
GOOGLE_DRIVE_SERVICE_EMAIL=sandeep.yadav@flame.edu.in   # whose refresh_token row in app.users to use
GOOGLE_DRIVE_FOLDER_ID=19Ol4Z4ebyUF-V9Y9WpMG-2XWVjcucmXe   # "SportsMasterClassPaymentScreenShot"
DRIVE_UPLOAD_CONCURRENCY=3     # semaphore permit count
DRIVE_POLL_INTERVAL_SECS=10
DRIVE_MAX_ATTEMPTS=5
```

### 5.3 Reading the refresh token — exact same query as `importAnnexureController.js`

```rust
// src/drive.rs
async fn get_refresh_token(pool: &PgPool, service_email: &str) -> Result<String, DriveError> {
    let row: Option<(String,)> = sqlx::query_as(
        r#"
        SELECT refresh_token FROM app.users
        WHERE email = $1 AND refresh_token IS NOT NULL
        ORDER BY id DESC LIMIT 1
        "#
    )
    .bind(service_email)
    .fetch_optional(pool)
    .await?;

    row.map(|(t,)| t).ok_or(DriveError::NoRefreshToken)
}
```

This is a byte-for-byte port of `findUserRowWithRefreshToken()`'s SQL from
`importAnnexureController.js` — same table, same `app` schema, same `ORDER BY id DESC LIMIT
1` (picks the most recently issued token if there happen to be multiple rows). Rust reads
this directly from the same Postgres database via the existing `PgPool` — no cross-service
call to Node needed.

### 5.4 Access token exchange + caching

```rust
struct TokenCache {
    access_token: RwLock<Option<(String, Instant)>>, // (token, expires_at)
}

async fn get_access_token(cfg: &Config, pool: &PgPool, cache: &TokenCache) -> Result<String, DriveError> {
    {
        let guard = cache.access_token.read().await;
        if let Some((token, expires_at)) = guard.as_ref() {
            if Instant::now() < *expires_at - Duration::from_secs(60) { // 60s safety margin
                return Ok(token.clone());
            }
        }
    }

    let refresh_token = get_refresh_token(pool, &cfg.google_drive_service_email).await?;

    let client = reqwest::Client::new();
    let resp = client.post("https://oauth2.googleapis.com/token")
        .form(&[
            ("grant_type", "refresh_token"),
            ("client_id", &cfg.google_client_id),
            ("client_secret", &cfg.google_client_secret),
            ("refresh_token", &refresh_token),
        ])
        .send().await?;

    #[derive(Deserialize)]
    struct TokenResponse { access_token: String, expires_in: u64 }
    let parsed: TokenResponse = resp.error_for_status()?.json().await?;

    let expires_at = Instant::now() + Duration::from_secs(parsed.expires_in);
    *cache.access_token.write().await = Some((parsed.access_token.clone(), expires_at));
    Ok(parsed.access_token)
}
```

Google access tokens are valid ~3600s; caching avoids a redundant refresh-token round trip
on every single upload in a batch — refresh only once near expiry, shared across the whole
worker process via `TokenCache` held in the worker's shared state (constructed once at
startup, passed into the drive loop alongside the `PgPool`).

### 5.5 Filename construction

```rust
fn build_drive_filename(stu_num: &str, student_name: &str, ext: &str) -> String {
    let sanitized: String = student_name
        .chars()
        .map(|c| if c.is_alphanumeric() || c == ' ' { c } else { '_' })
        .collect::<String>()
        .trim()
        .replace(' ', "_");
    format!("{}-{}.{}", stu_num.trim(), sanitized, ext)
}
// e.g. build_drive_filename("2023001234", "Jane O'Doe", "jpg")
//   -> "2023001234-Jane_ODoe.jpg"
```

### 5.6 Drive v3 multipart upload

```rust
async fn upload_to_drive(
    cfg: &Config,
    access_token: &str,
    file_path: &Path,
    drive_filename: &str,
) -> Result<(String, String), DriveError> {
    let file_bytes = tokio::fs::read(file_path).await?;
    let mime = mime_guess::from_path(file_path).first_or_octet_stream();

    let metadata = serde_json::json!({
        "name": drive_filename,
        "parents": [cfg.google_drive_folder_id],
    });

    let form = reqwest::multipart::Form::new()
        .part("metadata", reqwest::multipart::Part::text(metadata.to_string())
            .mime_str("application/json; charset=UTF-8")?)
        .part("file", reqwest::multipart::Part::bytes(file_bytes)
            .mime_str(mime.as_ref())?);

    let client = reqwest::Client::new();
    let resp = client
        .post("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink")
        .bearer_auth(access_token)
        .multipart(form)
        .send().await?
        .error_for_status()?;

    #[derive(Deserialize)]
    struct DriveFile { id: String, #[serde(rename = "webViewLink")] web_view_link: String }
    let parsed: DriveFile = resp.json().await?;
    Ok((parsed.id, parsed.web_view_link))
}
```

`fields=id,webViewLink` on the request keeps the response small and gets you both the file
ID (stored for API-level reference) and a directly clickable URL (stored for the admin
dashboard link in Phase 6) in one call.

### 5.7 The semaphore — exactly the concurrency control that was asked for

```rust
async fn drive_loop(pool: PgPool, cfg: Config, cache: Arc<TokenCache>) {
    let semaphore = Arc::new(tokio::sync::Semaphore::new(cfg.drive_upload_concurrency));

    loop {
        let jobs = sqlx::query_as::<_, DriveJob>(
            r#"
            SELECT pp.registration_id, pp.screenshot_path,
                   r.stu_num, r.student_name
            FROM app.sports_masterclass_payment_processing pp
            JOIN app.sports_masterclass_registrations r ON r.id = pp.registration_id
            WHERE pp.drive_upload_status = 'PENDING' AND pp.drive_attempts < $1
            ORDER BY pp.created_at ASC
            LIMIT 20
            FOR UPDATE SKIP LOCKED
            "#
        )
        .bind(cfg.drive_max_attempts)
        .fetch_all(&pool).await.unwrap_or_default();

        let mut handles = Vec::new();
        for job in jobs {
            let permit = semaphore.clone().acquire_owned().await.unwrap(); // blocks here until a slot frees up
            let pool = pool.clone();
            let cfg = cfg.clone();
            let cache = cache.clone();
            handles.push(tokio::spawn(async move {
                let _permit = permit; // held until this task ends — releases automatically on drop
                process_one_drive_job(&pool, &cfg, &cache, job).await
            }));
        }
        futures_util::future::join_all(handles).await;

        tokio::time::sleep(Duration::from_secs(cfg.drive_poll_interval_secs)).await;
    }
}
```

`acquire_owned().await` is what actually enforces the cap: with `DRIVE_UPLOAD_CONCURRENCY=3`,
the moment 3 uploads are in flight, a 4th `.acquire_owned()` call simply waits — no manual
counting, no risk of a bug letting concurrency slip past the limit. This directly addresses
the rate-limit concern: Google Drive's default per-user-per-100-seconds quota is generous
for 3 concurrent uploads of small (<8MB) files, and this same mechanism absorbs any future
registration burst without needing to touch this code again — just adjust the env var.

### 5.8 Per-job outcome handling

```
mark drive_upload_status='PROCESSING'
try:
    access_token = get_access_token(...)
    ext = infer from screenshot_path
    filename = build_drive_filename(stu_num, student_name, ext)
    (file_id, web_link) = upload_to_drive(...)
    UPDATE payment_processing SET drive_upload_status='COMPLETED',
        google_drive_file_id=file_id, google_drive_file_url=web_link,
        drive_uploaded_at=now()
except e:
    UPDATE payment_processing SET drive_upload_status='PENDING',
        drive_attempts = drive_attempts + 1, drive_last_error=e.message
    -- retried next poll, up to DRIVE_MAX_ATTEMPTS, then 'FAILED'
    -- (a 401 here specifically usually means the refresh token was revoked —
    --  log that case distinctly, since retrying won't help until it's re-authorized)
```

The local `screenshot_path` on disk (and `payment_screenshot_path` on the registration row)
is **never deleted** after a successful Drive upload — Drive is a backup/reconciliation
copy, the local file remains the primary evidence the admin dashboard links to directly
(faster than round-tripping through Drive's viewer for routine lookups).

### 5.9 Definition of done for Phase 5
- With `DRIVE_UPLOAD_CONCURRENCY=3` and 10 `PENDING` rows queued at once, log timestamps
  confirm at most 3 uploads are ever in flight simultaneously.
- A successful upload lands the file in the `SportsMasterClassPaymentScreenShot` Drive
  folder, named exactly `{stu_num}-{student_name}.{ext}`, and
  `google_drive_file_id`/`google_drive_file_url` are populated correctly.
- Manually revoking/corrupting the refresh token and re-running confirms the failure path
  increments `drive_attempts`, logs a distinct "refresh token invalid" message, and
  eventually lands on `FAILED` after `DRIVE_MAX_ATTEMPTS` rather than retrying forever.
- Access-token caching is confirmed working (log a line on every real token refresh — over a
  batch of 20 uploads within one token's ~3600s lifetime, you should see exactly one refresh
  call, not 20).
