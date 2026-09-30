# OCR-PHASE 7 — Enhancements & Safeguards
## Admin Screenshot Replacement & Transaction Date Verification

**Depends on:** OCR-Phases 1–6 complete and operational.  
**Delivers:**
1. **Admin Screenshot Replacement**: Empower Admins to replace accidental or incorrect student screenshots directly within the dashboard modal, auto-refreshing permanent disk storage and re-triggering the OCR pipeline.
2. **Transaction Date Alignment Verification**: Extract the payment transaction date via OCR and validate it against the registration submission timestamp (`created_at`) within a configurable window (e.g., 48 hours), preventing students from recycling old receipts.
3. **On-The-Spot Rejection Gate**: A fast date-check pass during upload so students who upload old/unrelated screenshots get rejected immediately before completing registration.

---

## 1. Pillar 1: Admin Screenshot Replacement

### 1.1 Problem & Use Case
Students occasionally upload:
- An incorrect image (e.g., class timetable, personal photo, or wrong merchant receipt).
- A cropped receipt that cuts off the UTR or date.
- Payment made under a sibling's/friend's UPI account where re-submission of the uncropped confirmation is required.

Once the student reaches out to the Admin/Office, the Admin needs a single-click mechanism to upload the corrected screenshot without having to delete the registration or edit the database manually.

### 1.2 User Experience Flow in Admin Dashboard
1. Admin navigates to **Sports MasterClass Dashboard** (`/sports-masterclass-dashboard`).
2. Clicks the 👁 **Action** button on the student row to open the Payment Processing Modal.
3. In the modal, next to the image preview, a **"Replace Screenshot"** button (with upload icon) is displayed.
4. Clicking opens a native file picker (`image/jpeg`, `image/png`, `image/webp`).
5. After file selection, a confirmation modal asks:
   > *"Replace screenshot for **[Student Name]** (ID: [stu_num])? This will overwrite the stored image and re-run OCR extraction."*
6. On confirm:
   - File is uploaded to `POST /api/sports-masterclass-registrations/:id/replace-screenshot`.
   - The permanent file on disk (`uploads/masterclass/permanent/{id}.jpg`) is overwritten.
   - Quality check runs, and OCR processing is re-triggered automatically.
   - Modal refreshes with the new image preview and updated OCR status badge.

### 1.3 Backend API Implementation

#### Route: `POST /api/sports-masterclass-registrations/:id/replace-screenshot`
- **Auth**: Protected by `validateToken` and `requireAdmin`.
- **Payload**: `multipart/form-data` with field `screenshot`.

#### Processing Logic:
```javascript
// server/controllers/sportsMasterClassRegistrationController.js

async replaceScreenshot(req, res) {
  const { id } = req.params;
  const file = req.file;

  if (!file) {
    return res.status(400).json({ message: 'No screenshot file provided' });
  }

  // 1. Fetch registration & payment processing records
  const reg = await SportsMasterClassRegistration.findByPk(id);
  if (!reg) {
    return res.status(404).json({ message: 'Registration not found' });
  }

  // 2. Identify target permanent path on disk
  const ext = path.extname(file.originalname).toLowerCase() || '.jpg';
  const targetFileName = `${id}${ext}`;
  const permanentDir = path.resolve(
    process.env.SCREENSHOT_PERMANENT_DIR || 
    '/opt/View/AcademicPlanning/rust-masterclass-service/uploads/masterclass/permanent'
  );
  
  if (!fs.existsSync(permanentDir)) {
    fs.mkdirSync(permanentDir, { recursive: true });
  }

  const targetPath = path.join(permanentDir, targetFileName);

  // 3. Overwrite permanent image file
  fs.writeFileSync(targetPath, file.buffer);

  // 4. Update Database: reset OCR and Drive upload state
  const [processing] = await SportsMasterClassPaymentProcessing.findOrCreate({
    where: { registration_id: id },
    defaults: {
      registration_id: id,
      screenshot_path: `permanent/${targetFileName}`,
      screenshot_original_filename: file.originalname,
      file_size_bytes: file.size,
      ocr_status: 'PENDING',
      drive_upload_status: 'PENDING',
    }
  });

  await processing.update({
    screenshot_path: `permanent/${targetFileName}`,
    screenshot_original_filename: file.originalname,
    file_size_bytes: file.size,
    ocr_status: 'PENDING',
    ocr_extracted_utr: null,
    ocr_confidence: null,
    ocr_matched_label: null,
    ocr_raw_text: null,
    ocr_attempts: 0,
    ocr_error_message: null,
    drive_upload_status: 'PENDING',
    drive_attempts: 0,
    updated_at: new Date()
  });

  await reg.update({
    payment_screenshot_path: `permanent/${targetFileName}`,
    updated_at: new Date()
  });

  // 5. Trigger immediate OCR re-processing
  try {
    const rustUrl = process.env.RUST_MASTERCLASS_URL || 'http://127.0.0.1:8087';
    await axios.post(`${rustUrl}/api/masterclass/registrations/${id}/ocr-retry`, {}, { timeout: 10000 });
  } catch (err) {
    logger.warn({ err: err.message }, 'Failed to trigger immediate OCR on Rust; fallback worker will pick it up.');
  }

  return res.json({
    success: true,
    message: 'Screenshot replaced successfully. OCR re-queued.',
    screenshot_path: `permanent/${targetFileName}`
  });
}
```

---

## 2. Pillar 2: Transaction Date Verification vs Submission Date

### 2.1 Problem & Vulnerability
Currently:
1. Students can upload a 6-month-old screenshot from an unrelated grocery or canteen purchase.
2. The OCR extracts the 12-digit UTR correctly (`confidence: HIGH`).
3. The registration appears valid because the UTR matches the format, even though the transaction is completely stale.

### 2.2 Solution Architecture
Every Indian UPI confirmation screen (Google Pay, PhonePe, Paytm, BHIM, Cred, Amazon Pay, Bank apps) stamps a transaction date/time.

By extracting this date during OCR and comparing it against the submission date (`created_at` timestamp):
- **Acceptance Window**: Transaction date must fall between `[created_at - 48 hours]` and `[created_at + 1 hour]` (accommodating slight phone clock skew).
- **Stale Transaction**: If date is older than 48 hours → **REJECT / FLAG**.
- **Future Transaction**: If date is ahead of server time by > 1 hour → **REJECT / FLAG** (indicates edited or fake screenshot).

```
   ┌──────────────────────────────────────────────────────────────┐
   │               UPI Payment Screenshot Received                │
   └──────────────────────────────┬───────────────────────────────┘
                                  │
                                  ▼
   ┌──────────────────────────────────────────────────────────────┐
   │              Extract Date Candidates via Regex               │
   │      (Formats: DD/MM/YYYY, DD Mon YYYY, Mon DD, YYYY)        │
   └──────────────────────────────┬───────────────────────────────┘
                                  │
                                  ▼
   ┌──────────────────────────────────────────────────────────────┐
   │         Compare Extracted Date vs Submission Date            │
   │              delta_hours = (submitted - txn_date)            │
   └──────────────┬───────────────────────────────┬───────────────┘
                  │                               │
     delta_hours <= 48 hrs           delta_hours > 48 hrs OR < -1 hr
                  ▼                               ▼
       ┌──────────────────────┐        ┌──────────────────────┐
       │   🟢 DATE_VERIFIED   │        │   🔴 STALE / FUTURE  │
       │   Registration Valid │        │    Flagged / Rejected│
       └──────────────────────┘        └──────────────────────┘
```

### 2.3 Regex Patterns for Indian UPI Apps
Add to `rust-masterclass-service/src/ocr.rs`:

```rust
// 1. Numeric date: DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
static NUMERIC_DATE_REGEX: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\b(0[1-9]|[12][0-9]|3[01])[-/.](0[1-9]|1[012])[-/.](202\d)\b").unwrap()
});

// 2. Text month date: DD Mon YYYY (e.g. "27 Sep 2026", "27 September 2026")
static TEXT_DATE_REGEX: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\b(0[1-9]|[12][0-9]|3[01])\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(202\d)\b").unwrap()
});

// 3. Anchored date labels: "Paid on 27 Sep 2026", "Completed on 27/09/2026"
static ANCHORED_DATE_REGEX: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)(?:paid\s*on|completed\s*on|transferred\s*on|date\s*[:\-])\s*(\d{1,2}[-/\s][A-Za-z0-9]+[-/\s]\d{2,4})").unwrap()
});
```

### 2.4 Date Parsing & Comparison Logic (`ocr.rs`)

```rust
pub struct DateVerificationResult {
    pub extracted_date: Option<chrono::NaiveDate>,
    pub status: DateStatus,
    pub difference_hours: Option<f64>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum DateStatus {
    Verified,      // Within acceptable 48-hour window
    StaleDate,     // Older than 48 hours
    FutureDate,    // Clock skewed > 1 hour into future
    Undetected,    // No date found in image text (requires manual check)
}

pub fn verify_transaction_date(
    raw_text: &str,
    submission_time: chrono::DateTime<chrono::Utc>,
    max_age_hours: i64,
) -> DateVerificationResult {
    let extracted_date = parse_date_from_text(raw_text);

    match extracted_date {
        Some(txn_date) => {
            let submission_date = submission_time.naive_utc().date();
            let days_diff = (submission_date - txn_date).num_days();
            let hours_diff = (days_diff * 24) as f64;

            let status = if hours_diff > (max_age_hours as f64) {
                DateStatus::StaleDate
            } else if hours_diff < -2.0 {
                DateStatus::FutureDate
            } else {
                DateStatus::Verified
            };

            DateVerificationResult {
                extracted_date: Some(txn_date),
                status,
                difference_hours: Some(hours_diff),
            }
        }
        None => DateVerificationResult {
            extracted_date: None,
            status: DateStatus::Undetected,
            difference_hours: None,
        }
    }
}
```

---

## 3. Pillar 3: On-The-Spot Rejection vs. Background Detection

### 3.1 Two-Stage Guardrails

To give the student an immediate on-the-spot rejection without slowing down valid submissions, we implement a **two-stage verification**:

| Stage | Where It Runs | Execution | Action on Old Date |
|---|---|---|---|
| **Stage 1: Fast Date Gate** | `/upload-screenshot` | Synchronous (< 300ms, fast targeted crop) | **Blocks student on the spot** with clear error message: *"Screenshot shows payment dated [Date]. Only payments made within the last 48 hours are accepted."* |
| **Stage 2: Deep OCR Pipeline** | Inline Async / Background Worker | Asynchronous (Full resolution + Tesseract) | Sets `date_verification_status` and flags registration for Admin review if date is suspicious or missing. |

### 3.2 Database Schema Additions (`app.sports_masterclass_payment_processing`)

Execute via SQL migration:
```sql
ALTER TABLE app.sports_masterclass_payment_processing
    ADD COLUMN IF NOT EXISTS ocr_extracted_date DATE,
    ADD COLUMN IF NOT EXISTS date_verification_status VARCHAR(30) DEFAULT 'PENDING',
    ADD COLUMN IF NOT EXISTS date_difference_hours NUMERIC(6, 2);

-- Status constraint
ALTER TABLE app.sports_masterclass_payment_processing
    DROP CONSTRAINT IF EXISTS chk_masterclass_date_status;

ALTER TABLE app.sports_masterclass_payment_processing
    ADD CONSTRAINT chk_masterclass_date_status CHECK (
        date_verification_status IN ('PENDING', 'VERIFIED', 'STALE_DATE', 'FUTURE_DATE', 'UNDETECTED')
    );

CREATE INDEX IF NOT EXISTS ix_masterclass_payproc_date_status
    ON app.sports_masterclass_payment_processing (date_verification_status);
```

---

## 4. UI Enhancements in Admin Dashboard

### 4.1 Dashboard Table & Modal Badges
In [`SportsMasterClassDashboard.jsx`](file:///d:/AcademicPlanning/AcademicPlanning/Code/src/pages/SportsMasterClassDashboard.jsx):

1. **Date Verification Badge** in the OCR Details panel:
   - 🟢 `VERIFIED`: Green badge `"Date Valid (27 Sep 2026)"`
   - 🔴 `STALE_DATE`: Red badge `"Stale Date: 12 Aug 2026 (46 days old!)"`
   - 🟡 `UNDETECTED`: Yellow badge `"Date Unclear (Verify Manually)"`

2. **Replace Screenshot UI**:
   - Above the screenshot preview, an **"Upload Replacement"** button:
   ```jsx
   <Button
     size="xs"
     colorScheme="orange"
     leftIcon={<AttachmentIcon />}
     onClick={() => replaceInputRef.current.click()}
     isLoading={isUploading}
   >
     Replace Screenshot
   </Button>
   <input
     type="file"
     ref={replaceInputRef}
     style={{ display: 'none' }}
     accept="image/jpeg,image/png,image/webp"
     onChange={handleFileReplacement}
   />
   ```

---

## 5. Rollout & Verification Checklist

- [ ] Run the SQL migration adding date verification columns to `app.sports_masterclass_payment_processing`.
- [ ] Add the `POST /api/sports-masterclass-registrations/:id/replace-screenshot` endpoint in Node.js server.
- [ ] Update `SportsMasterClassDashboard.jsx` with the Replace Screenshot file picker and Date Verification badge.
- [ ] Deploy and test replacing screenshot on registration `#5`:
  - Verify that the image on disk updates.
  - Verify that the modal displays the newly uploaded image immediately.
  - Verify that OCR re-extracts the UTR and verifies the transaction date.
- [ ] Test on-the-spot rejection with an old screenshot (e.g., from August 2026) to confirm student rejection behavior.
