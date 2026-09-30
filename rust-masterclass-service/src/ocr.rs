// rust-masterclass-service/src/ocr.rs
// Phase 4 — OCR pipeline: image preprocessing via `image`/`imageproc`,
// Tesseract CLI shelled out via std::process::Command, UTR regex extraction.
// Phase 7 — Date extraction and verification added.
// All functions here are designed to be called inside tokio::task::spawn_blocking.

use chrono::NaiveDate;
use image::imageops::FilterType;
use image::{DynamicImage, GenericImageView};
use imageproc::contrast::stretch_contrast;
use regex::Regex;
use std::path::{Path, PathBuf};
use std::sync::LazyLock;

// ── Path resolution helper ───────────────────────────────────────────────────

/// Resolve raw screenshot path (e.g. "permanent/2.jpg") to an actual existing file on disk.
pub fn resolve_screenshot_path(screenshot_path: &str) -> PathBuf {
    let direct = Path::new(screenshot_path);
    if direct.exists() {
        return direct.to_path_buf();
    }
    // Check relative to uploads/masterclass
    let in_uploads = Path::new("uploads/masterclass").join(screenshot_path);
    if in_uploads.exists() {
        return in_uploads;
    }
    // Check filename in uploads/masterclass/permanent or staging
    if let Some(name) = direct.file_name() {
        let perm = Path::new("uploads/masterclass/permanent").join(name);
        if perm.exists() {
            return perm;
        }
        let stag = Path::new("uploads/masterclass/staging").join(name);
        if stag.exists() {
            return stag;
        }
        let perm_flat = Path::new("permanent").join(name);
        if perm_flat.exists() {
            return perm_flat;
        }
    }
    direct.to_path_buf()
}

// ── Regex patterns ─────────────────────────────────────────────────────────────

/// Label-anchored: UTR/UPI Ref/RRN/Ref ID/Txn ID/Transaction ID followed within 20 chars by a 12-digit run.
static LABEL_PATTERN: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)(UTR|UPI\s*Ref(?:\s*No\.?)?|RRN|Ref\s*ID|Txn\s*ID|Transaction\s*ID|Google\s*Txn\s*ID)\D{0,20}(\d{12})").unwrap()
});

/// Fallback: any standalone 12-digit run (word-boundary delimited).
static STANDALONE_PATTERN: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\b(\d{12})\b").unwrap()
});

// ── Phase 7: Date extraction regexes ──────────────────────────────────────────

/// 1. Numeric date: DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
static NUMERIC_DATE_REGEX: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\b(0[1-9]|[12][0-9]|3[01])[-/.](0[1-9]|1[012])[-/.](202\d)\b").unwrap()
});

/// 2. Text month date: DD Mon YYYY (e.g. "27 Sep 2026", "27 Sep, 2026", "27 September 2026")
static TEXT_DATE_REGEX: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\b(0?[1-9]|[12][0-9]|3[01])\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?),?\s+(202\d)\b").unwrap()
});

/// 3. Month first date: Mon DD, YYYY (e.g. "Sep 27, 2026", "September 27 2026" - GPay/PhonePe)
static MONTH_FIRST_DATE_REGEX: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(0?[1-9]|[12][0-9]|3[01]),?\s+(202\d)\b").unwrap()
});

/// 4. Anchored labels: "Paid on ...", "Completed on ...", "Date: ..."
static ANCHORED_DATE_REGEX: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)(?:paid\s*on|completed\s*on|transferred\s*on|date\s*[:\-])\s*(\d{1,2}[-/\s][A-Za-z0-9]+[-/\s]\d{2,4})").unwrap()
});

// ── Phase 7: Date verification types & logic ─────────────────────────────────

/// Outcome of checking the transaction date against a submission time.
#[derive(Debug, Clone, PartialEq)]
pub enum DateStatus {
    /// Transaction date is within the acceptable window (≤ `max_age_hours` before submission)
    Verified,
    /// Transaction date is older than `max_age_hours` before submission
    StaleDate,
    /// Transaction date is more than 2 hours *after* the server-side submission time
    FutureDate,
    /// No recognisable date found in the OCR text — requires manual admin check
    Undetected,
}

#[derive(Debug)]
pub struct DateVerificationResult {
    pub extracted_date: Option<NaiveDate>,
    pub status: DateStatus,
    /// Positive = transaction is older than submission (hours); negative = future.
    pub difference_hours: Option<f64>,
}

/// Convert month name string to 1..=12
fn month_name_to_number(name: &str) -> Option<u32> {
    match name.to_lowercase().as_str() {
        s if s.starts_with("jan") => Some(1),
        s if s.starts_with("feb") => Some(2),
        s if s.starts_with("mar") => Some(3),
        s if s.starts_with("apr") => Some(4),
        "may" => Some(5),
        s if s.starts_with("jun") => Some(6),
        s if s.starts_with("jul") => Some(7),
        s if s.starts_with("aug") => Some(8),
        s if s.starts_with("sep") => Some(9),
        s if s.starts_with("oct") => Some(10),
        s if s.starts_with("nov") => Some(11),
        s if s.starts_with("dec") => Some(12),
        _ => None,
    }
}

/// Extract the first plausible date from OCR raw text and verify it against the
/// submission timestamp.
///
/// `max_age_hours` is typically 48 (configurable, but the fast gate uses 48 h).
pub fn verify_transaction_date(
    raw_text: &str,
    submission_time: chrono::DateTime<chrono::Utc>,
    max_age_hours: i64,
) -> DateVerificationResult {
    match parse_date_from_text(raw_text) {
        Some(txn_date) => {
            let submission_date = submission_time.naive_utc().date();
            // Positive days_diff → transaction is in the past relative to submission
            let days_diff = (submission_date - txn_date).num_days();
            let hours_diff = (days_diff * 24) as f64;

            let status = if hours_diff > max_age_hours as f64 {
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
        },
    }
}

/// Attempt to extract the first plausible payment date from raw OCR text.
/// Tries anchored labels first (most specific), then text-month, then month-first, then numeric.
pub fn parse_date_from_text(raw_text: &str) -> Option<NaiveDate> {
    // 1. Anchored label pattern ("Paid on 27 Sep 2026")
    if let Some(cap) = ANCHORED_DATE_REGEX.captures(raw_text) {
        let candidate = cap[1].trim();
        if let Some(date) = try_parse_date(candidate) {
            return Some(date);
        }
    }

    // 2. Text-month date ("27 Sep 2026", "27 Sep, 2026")
    for cap in TEXT_DATE_REGEX.captures_iter(raw_text) {
        if let (Ok(day), Some(month), Ok(year)) = (
            cap[1].parse::<u32>(),
            month_name_to_number(&cap[2]),
            cap[3].parse::<i32>(),
        ) {
            if let Some(date) = NaiveDate::from_ymd_opt(year, month, day) {
                return Some(date);
            }
        }
    }

    // 3. Month-first date ("Sep 27, 2026", "September 27 2026")
    for cap in MONTH_FIRST_DATE_REGEX.captures_iter(raw_text) {
        if let (Some(month), Ok(day), Ok(year)) = (
            month_name_to_number(&cap[1]),
            cap[2].parse::<u32>(),
            cap[3].parse::<i32>(),
        ) {
            if let Some(date) = NaiveDate::from_ymd_opt(year, month, day) {
                return Some(date);
            }
        }
    }

    // 4. Numeric date ("27/09/2026")
    for cap in NUMERIC_DATE_REGEX.captures_iter(raw_text) {
        if let (Ok(day), Ok(month), Ok(year)) = (
            cap[1].parse::<u32>(),
            cap[2].parse::<u32>(),
            cap[3].parse::<i32>(),
        ) {
            if let Some(date) = NaiveDate::from_ymd_opt(year, month, day) {
                return Some(date);
            }
        }
    }

    None
}

/// Try to parse a raw string like "27 Sep 2026" into a NaiveDate.
fn try_parse_text_month_date(s: &str) -> Option<NaiveDate> {
    let formats = [
        "%d %b %Y",  // "27 Sep 2026"
        "%d %B %Y",  // "27 September 2026"
    ];
    for fmt in &formats {
        if let Ok(date) = NaiveDate::parse_from_str(s, fmt) {
            return Some(date);
        }
    }
    None
}

/// Try to parse various date string layouts that don't fit the regex capture groups cleanly.
fn try_parse_date(s: &str) -> Option<NaiveDate> {
    // Normalise separators
    let normalised = s.replace('-', "/").replace('.', "/");
    // Numeric DD/MM/YYYY
    if let Ok(date) = NaiveDate::parse_from_str(&normalised, "%d/%m/%Y") {
        return Some(date);
    }
    // Text-month from anchored capture
    if let Some(date) = try_parse_text_month_date(s) {
        return Some(date);
    }
    None
}

// ── Public result type ─────────────────────────────────────────────────────────

#[derive(Debug)]
pub enum OcrOutcome {
    /// UTR successfully extracted.
    Extracted {
        utr: String,
        confidence: String, // "HIGH" or "MEDIUM"
        matched_label: Option<String>,
        raw_text: String,
    },
    /// Pipeline ran fine but no unambiguous UTR was found.
    /// The registration remains fully valid — this is not an error state for the student.
    NotFound { raw_text: String },
    /// Tesseract missing/crashed, file unreadable, etc. — retry-eligible.
    PipelineError {
        #[allow(dead_code)]
        message: String,
    },
}

// ── Public entry point ─────────────────────────────────────────────────────────

/// Run the full OCR pipeline on the screenshot at `screenshot_path`.
/// Must be called from `tokio::task::spawn_blocking` — all I/O is blocking.
pub fn run_ocr_pipeline(screenshot_path: &str) -> OcrOutcome {
    let resolved_path = resolve_screenshot_path(screenshot_path);

    // 1. Load full-resolution image.
    let img = match image::open(&resolved_path) {
        Ok(i) => i,
        Err(e) => {
            return OcrOutcome::PipelineError {
                message: format!("Failed to open image '{}' (resolved '{:?}'): {}", screenshot_path, resolved_path, e),
            }
        }
    };

    // 2. Dark-mode detection → invert if mean luminance < 100.
    let img = maybe_invert(img);

    // 3. Preprocess: grayscale → contrast stretch → upscale if needed.
    let img = preprocess(img);

    // 4. Write processed image to a temp PNG.
    let temp_path = match write_temp_png(&img) {
        Ok(p) => p,
        Err(e) => {
            return OcrOutcome::PipelineError {
                message: format!("Failed to write temp PNG: {}", e),
            }
        }
    };

    // 5. Shell out to tesseract.
    let raw_text = match run_tesseract(&temp_path) {
        Ok(t) => t,
        Err(e) => {
            // Always clean up the temp file, even on error.
            let _ = std::fs::remove_file(&temp_path);
            return OcrOutcome::PipelineError { message: e };
        }
    };

    // Always clean up the temp file.
    let _ = std::fs::remove_file(&temp_path);

    // 6 + 7. Extract via regex and return.
    extract_utr(raw_text)
}

// ── Internal helpers ───────────────────────────────────────────────────────────

/// Sample mean luma from a grayscale view of `img`.
fn mean_luma(img: &DynamicImage) -> f64 {
    let luma = img.to_luma8();
    let (w, h) = luma.dimensions();
    let sample_step = ((w * h) / 10_000).max(1);
    let mut total: f64 = 0.0;
    let mut count: u64 = 0;
    for (i, pixel) in luma.pixels().enumerate() {
        if i as u32 % sample_step == 0 {
            total += pixel[0] as f64;
            count += 1;
        }
    }
    if count > 0 { total / count as f64 } else { 255.0 }
}

/// Compute mean luminance; if < 100, invert (Tesseract is tuned for dark-on-light).
fn maybe_invert(img: DynamicImage) -> DynamicImage {
    let luma = mean_luma(&img);
    if luma < 100.0 {
        tracing::debug!(mean_luma = luma, "Dark-mode image detected — inverting");
        let mut rgb = img.to_rgb8();
        image::imageops::invert(&mut rgb);
        DynamicImage::ImageRgb8(rgb)
    } else {
        img
    }
}

/// Preprocess: grayscale → contrast stretch → upscale if shorter side < 1000px.
fn preprocess(img: DynamicImage) -> DynamicImage {
    // Grayscale
    let gray = img.to_luma8();

    // Mild contrast stretch: clamp bottom/top 5 levels to increase document contrast.
    let stretched = stretch_contrast(&gray, 5, 250, 0, 255);

    let dyn_img = DynamicImage::ImageLuma8(stretched);

    // Upscale if shorter side < 1000px (Tesseract accuracy improves significantly).
    let (w, h) = dyn_img.dimensions();
    let short_side = w.min(h);
    if short_side < 1000 {
        let scale = 1000.0 / short_side as f64;
        let new_w = (w as f64 * scale).round() as u32;
        let new_h = (h as f64 * scale).round() as u32;
        tracing::debug!(
            orig_w = w, orig_h = h, new_w, new_h,
            "Upscaling image for Tesseract accuracy"
        );
        dyn_img.resize(new_w, new_h, FilterType::Lanczos3)
    } else {
        dyn_img
    }
}

/// Write a processed image to a uniquely-named temp PNG. Returns the path string.
fn write_temp_png(img: &DynamicImage) -> Result<String, String> {
    let temp_dir = std::env::temp_dir();
    let filename = format!("mcl_ocr_{}.png", uuid::Uuid::new_v4());
    let path = temp_dir.join(filename);
    img.save(&path)
        .map_err(|e| format!("Failed to save temp PNG: {}", e))?;
    path.to_str()
        .map(|s| s.to_string())
        .ok_or_else(|| "Temp path is not valid UTF-8".to_string())
}

/// Run Tesseract directly on `path` (no preprocessing) and return the raw stdout text.
/// Used by the Stage-1 fast date gate in `upload_screenshot.rs`.
/// Must be called from `tokio::task::spawn_blocking`.
#[allow(dead_code)]
pub fn run_tesseract_on_path(path: &str) -> Result<String, String> {
    run_tesseract(path)
}

/// Shell out to the `tesseract` CLI binary with --psm 6.
fn run_tesseract(temp_png_path: &str) -> Result<String, String> {
    let output = std::process::Command::new("tesseract")
        .arg(temp_png_path)
        .arg("stdout")
        .arg("--psm")
        .arg("6") // "uniform block of text" — good default for receipt cards
        .output()
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                "tesseract binary not found — install with: apt install tesseract-ocr".to_string()
            } else {
                format!("Failed to run tesseract: {}", e)
            }
        })?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("tesseract exited non-zero: {}", stderr.trim()));
    }

    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

/// Apply the §4.4 decision tree and return an OcrOutcome.
fn extract_utr(raw_text: String) -> OcrOutcome {
    let label_matches: Vec<_> = LABEL_PATTERN.captures_iter(&raw_text).collect();

    match label_matches.len() {
        1 => {
            // Exactly one label-anchored match → HIGH confidence.
            let cap = &label_matches[0];
            let utr = cap[2].to_string();
            let matched_label = cap[1].to_string();
            tracing::info!(utr, matched_label, "OCR extracted UTR (HIGH confidence)");
            OcrOutcome::Extracted {
                utr,
                confidence: "HIGH".to_string(),
                matched_label: Some(matched_label),
                raw_text,
            }
        }
        0 => {
            // No label match — try standalone 12-digit fallback.
            let standalone_matches: Vec<_> = STANDALONE_PATTERN.captures_iter(&raw_text).collect();
            match standalone_matches.len() {
                1 => {
                    let utr = standalone_matches[0][1].to_string();
                    tracing::info!(utr, "OCR extracted UTR (MEDIUM confidence, standalone)");
                    OcrOutcome::Extracted {
                        utr,
                        confidence: "MEDIUM".to_string(),
                        matched_label: None,
                        raw_text,
                    }
                }
                n => {
                    // 0 or >1 → ambiguous or absent → NotFound.
                    tracing::info!(
                        standalone_count = n,
                        "No unambiguous UTR found via standalone fallback"
                    );
                    OcrOutcome::NotFound { raw_text }
                }
            }
        }
        n => {
            // >1 label match → ambiguous → NotFound (do not guess between multiple candidates).
            tracing::info!(
                label_count = n,
                "Multiple label-anchored UTR candidates — flagging as ambiguous, needs admin review"
            );
            OcrOutcome::NotFound { raw_text }
        }
    }
}
