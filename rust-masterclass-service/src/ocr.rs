// rust-masterclass-service/src/ocr.rs
// Phase 4 — OCR pipeline: image preprocessing via `image`/`imageproc`,
// Tesseract CLI shelled out via std::process::Command, UTR regex extraction.
// Phase 7 — Date extraction and verification added.
// Phase 8 — Procedural UTR classifier (utr_classifier.rs) resolves ambiguous
//            multi-candidate situations instead of always failing to manual review.
// All functions here are designed to be called inside tokio::task::spawn_blocking.

use crate::utr_classifier;
use chrono::{Datelike, NaiveDate, NaiveDateTime, NaiveTime};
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

/// Label-anchored: UTR / UPI Ref / RRN / Ref ID / Txn ID / Transaction ID / Transcion ID / ID / Payment ID / etc.
/// followed within 25 non-digit chars by a 12-digit run.
static LABEL_PATTERN: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)((?:\bID\b|UTR(?:\s*No\.?)?|UPI\s*(?:Ref(?:erence)?|Txn|Transaction)?(?:\s*No\.?|\s*ID)?|RRN(?:\s*No\.?)?|Ref(?:erence)?\s*(?:ID|No\.?)|Txn\s*(?:ID|No\.?)|Trans[a-z]*tion\s*(?:ID|No\.?)|Google\s*(?:Txn|Transaction)\s*ID|Payment\s*ID|Order\s*ID|Transfer\s*ID|Bank\s*Ref(?:erence)?(?:\s*No\.?)?|IMPS(?:\s*Ref(?:erence)?)?))\D{0,25}(\d{12})").unwrap()
});

/// Fallback: any standalone 12-digit run (word-boundary delimited).
static STANDALONE_PATTERN: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\b(\d{12})\b").unwrap()
});

// ── Phase 7: Date extraction regexes ──────────────────────────────────────────

/// 1. Numeric date: DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY or DD/MM/YY
static NUMERIC_DATE_REGEX: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\b(0?[1-9]|[12][0-9]|3[01])[-/.](0?[1-9]|1[012])[-/.](20\d{2}|\d{2})\b").unwrap()
});

/// 2. ISO numeric date: YYYY-MM-DD or YYYY/MM/DD
static ISO_DATE_REGEX: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\b(20\d{2})[-/.](0?[1-9]|1[012])[-/.](0?[1-9]|[12][0-9]|3[01])\b").unwrap()
});

/// 3. Text month date: DD Mon YYYY (e.g. "27 Sep 2026", "27th September 2026", "27-Sep-2026", "27 Sep")
static TEXT_DATE_REGEX: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\b(0?[1-9]|[12][0-9]|3[01])(?:st|nd|rd|th)?[-/\s,]+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)(?:[-/\s,]+(20\d{2}|\d{2}))?\b").unwrap()
});

/// 4. Month first date: Mon DD, YYYY (e.g. "Sep 27, 2026", "September 27th", "Sep 27")
static MONTH_FIRST_DATE_REGEX: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)[-/\s,]+(0?[1-9]|[12][0-9]|3[01])(?:st|nd|rd|th)?(?:[-/\s,]+(20\d{2}|\d{2}))?\b").unwrap()
});

/// 5. Anchored labels: "Paid on ...", "Completed on ...", "Date: ..."
static ANCHORED_DATE_REGEX: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)(?:paid\s*on|completed\s*on|transferred\s*on|payment\s*date|txn\s*date|transaction\s*date|date\s*[:\-])\s*([^\n\r,]+)").unwrap()
});

/// 6. Time extraction: e.g. "11:05 am", "11:05:30 AM", "16:45", "16:45:00"
static TIME_REGEX: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\b([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?\s*(am|pm)?\b").unwrap()
});

// ── Phase 7: Date verification types & logic ─────────────────────────────────

/// Outcome of checking the transaction date against a submission time.
#[derive(Debug, Clone, PartialEq)]
pub enum DateStatus {
    /// Transaction date is within the acceptable window (≤ `max_age_hours` before submission)
    Verified,
    /// Transaction date is older than `max_age_hours` before submission
    StaleDate,
    /// Transaction date is more than 1 hour *after* the server-side submission time
    FutureDate,
    /// No recognisable date found in the OCR text — requires manual admin check
    Undetected,
}

#[derive(Debug, Clone)]
pub struct DateVerificationResult {
    pub extracted_date: Option<NaiveDate>,
    pub extracted_time: Option<NaiveTime>,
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

/// Parse time from raw OCR text (e.g. "11:05 am", "16:30:15").
pub fn parse_time_from_text(raw_text: &str) -> Option<NaiveTime> {
    if let Some(cap) = TIME_REGEX.captures(raw_text) {
        let mut hour: u32 = cap[1].parse().ok()?;
        let min: u32 = cap[2].parse().ok()?;
        let sec: u32 = cap.get(3).and_then(|m| m.as_str().parse().ok()).unwrap_or(0);
        if let Some(meridiem) = cap.get(4) {
            let m = meridiem.as_str().to_lowercase();
            if m == "pm" && hour < 12 {
                hour += 12;
            } else if m == "am" && hour == 12 {
                hour = 0;
            }
        }
        return NaiveTime::from_hms_opt(hour, min, sec);
    }
    None
}

/// Extract the first plausible date & time from OCR raw text and verify it against the
/// submission timestamp using Indian Standard Time (IST, UTC+05:30).
pub fn verify_transaction_date(
    raw_text: &str,
    submission_time: chrono::DateTime<chrono::Utc>,
    max_age_hours: i64,
) -> DateVerificationResult {
    // Convert submission time to Indian Standard Time (IST, UTC+05:30)
    let ist = chrono::FixedOffset::east_opt(5 * 3600 + 1800).unwrap();
    let now_ist = submission_time.with_timezone(&ist);
    let sub_date = now_ist.date_naive();

    // Check for relative words first
    let lower_text = raw_text.to_lowercase();
    let mut extracted_date = None;
    if lower_text.contains("today") {
        extracted_date = Some(sub_date);
    } else if lower_text.contains("yesterday") {
        extracted_date = Some(sub_date - chrono::Duration::days(1));
    }

    if extracted_date.is_none() {
        extracted_date = parse_date_from_text(raw_text, now_ist.year());
    }

    let extracted_time = parse_time_from_text(raw_text);

    let result = match extracted_date {
        Some(txn_date) => {
            let diff_hours = if let Some(txn_time) = extracted_time {
                let txn_dt = NaiveDateTime::new(txn_date, txn_time);
                let sub_dt = now_ist.naive_local();
                let diff_secs = (sub_dt - txn_dt).num_seconds() as f64;
                diff_secs / 3600.0
            } else {
                let days_diff = (sub_date - txn_date).num_days();
                if days_diff == 0 {
                    0.0
                } else {
                    (days_diff as f64) * 24.0
                }
            };

            let status = if diff_hours > (max_age_hours as f64) {
                DateStatus::StaleDate
            } else if diff_hours < -1.0 {
                // More than 1 hour in the future (allowing slight phone clock skew)
                DateStatus::FutureDate
            } else {
                DateStatus::Verified
            };

            DateVerificationResult {
                extracted_date: Some(txn_date),
                extracted_time,
                status,
                difference_hours: Some(diff_hours),
            }
        }
        None => DateVerificationResult {
            extracted_date: None,
            extracted_time: None,
            status: DateStatus::Undetected,
            difference_hours: None,
        },
    };

    tracing::info!(
        status = ?result.status,
        extracted_date = ?result.extracted_date,
        extracted_time = ?result.extracted_time,
        diff_hours = ?result.difference_hours,
        max_age_hours,
        "Phase 7: Date verification evaluated"
    );

    result
}

/// Attempt to extract the first plausible payment date from raw OCR text.
pub fn parse_date_from_text(raw_text: &str, current_year: i32) -> Option<NaiveDate> {
    // 1. Anchored label pattern ("Paid on 27 Sep 2026")
    if let Some(cap) = ANCHORED_DATE_REGEX.captures(raw_text) {
        let candidate = cap[1].trim();
        if let Some(date) = try_parse_date(candidate, current_year) {
            return Some(date);
        }
    }

    // 2. Text-month date ("27 Sep 2026", "27th Sep, 2026", "27 Sep")
    for cap in TEXT_DATE_REGEX.captures_iter(raw_text) {
        if let (Ok(day), Some(month)) = (
            cap[1].parse::<u32>(),
            month_name_to_number(&cap[2]),
        ) {
            let year = cap.get(3)
                .and_then(|y| {
                    let s = y.as_str();
                    if s.len() == 2 {
                        s.parse::<i32>().ok().map(|yr| 2000 + yr)
                    } else {
                        s.parse::<i32>().ok()
                    }
                })
                .unwrap_or(current_year);

            if let Some(date) = NaiveDate::from_ymd_opt(year, month, day) {
                return Some(date);
            }
        }
    }

    // 3. Month-first date ("Sep 27, 2026", "September 27")
    for cap in MONTH_FIRST_DATE_REGEX.captures_iter(raw_text) {
        if let (Some(month), Ok(day)) = (
            month_name_to_number(&cap[1]),
            cap[2].parse::<u32>(),
        ) {
            let year = cap.get(3)
                .and_then(|y| {
                    let s = y.as_str();
                    if s.len() == 2 {
                        s.parse::<i32>().ok().map(|yr| 2000 + yr)
                    } else {
                        s.parse::<i32>().ok()
                    }
                })
                .unwrap_or(current_year);

            if let Some(date) = NaiveDate::from_ymd_opt(year, month, day) {
                return Some(date);
            }
        }
    }

    // 4. ISO date ("2026-09-27")
    for cap in ISO_DATE_REGEX.captures_iter(raw_text) {
        if let (Ok(year), Ok(month), Ok(day)) = (
            cap[1].parse::<i32>(),
            cap[2].parse::<u32>(),
            cap[3].parse::<u32>(),
        ) {
            if let Some(date) = NaiveDate::from_ymd_opt(year, month, day) {
                return Some(date);
            }
        }
    }

    // 5. Numeric date ("27/09/2026", "27-09-26")
    for cap in NUMERIC_DATE_REGEX.captures_iter(raw_text) {
        if let (Ok(day), Ok(month), Ok(raw_year)) = (
            cap[1].parse::<u32>(),
            cap[2].parse::<u32>(),
            cap[3].parse::<i32>(),
        ) {
            let year = if raw_year < 100 { 2000 + raw_year } else { raw_year };
            if let Some(date) = NaiveDate::from_ymd_opt(year, month, day) {
                return Some(date);
            }
        }
    }

    None
}

/// Try to parse various date string layouts that don't fit the regex capture groups cleanly.
fn try_parse_date(s: &str, current_year: i32) -> Option<NaiveDate> {
    // Normalise separators
    let normalised = s.replace('-', "/").replace('.', "/");
    // Numeric DD/MM/YYYY
    if let Ok(date) = NaiveDate::parse_from_str(&normalised, "%d/%m/%Y") {
        return Some(date);
    }
    // Numeric DD/MM/YY
    if let Ok(date) = NaiveDate::parse_from_str(&normalised, "%d/%m/%y") {
        return Some(date);
    }
    // Text-month formats
    let formats = [
        "%d %b %Y",
        "%d %B %Y",
        "%b %d %Y",
        "%B %d %Y",
        "%d %b, %Y",
        "%d %B, %Y",
        "%b %d, %Y",
        "%B %d, %Y",
    ];
    for fmt in &formats {
        if let Ok(date) = NaiveDate::parse_from_str(s, fmt) {
            return Some(date);
        }
    }
    // If year omitted, try without year
    let without_year_fmts = [
        "%d %b",
        "%d %B",
        "%b %d",
        "%B %d",
    ];
    for fmt in &without_year_fmts {
        if let Ok(date) = NaiveDate::parse_from_str(s, fmt) {
            return date.with_year(current_year);
        }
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

    if !label_matches.is_empty() {
        let mut unique_utrs = std::collections::HashSet::new();
        for cap in &label_matches {
            unique_utrs.insert(cap[2].to_string());
        }

        if unique_utrs.len() == 1 {
            // All matched labels point to the same 12-digit number (e.g. Transaction ID and UTR or ID)
            let utr = unique_utrs.into_iter().next().unwrap();
            let matched_label = label_matches[0][1].to_string();
            tracing::info!(utr, matched_label, "OCR extracted UTR (HIGH confidence)");
            return OcrOutcome::Extracted {
                utr,
                confidence: "HIGH".to_string(),
                matched_label: Some(matched_label),
                raw_text,
            };
        } else {
            // ── Phase 8: Procedural classifier ─────────────────────────────────
            // Multiple *different* 12-digit values — each under its own label.
            // Instead of immediately giving up, feed every capture to the
            // utr_classifier which scores each candidate using:
            //   • label priority weights (from training_data/utr_examples.json)
            //   • context keyword bonuses (NEFT/UPI/success vs order/merchant)
            //   • position-in-text bonus for the first-appearing label
            // Only decides when the score gap exceeds min_score_gap_to_decide.
            let candidate_count = unique_utrs.len();
            tracing::info!(
                candidate_count,
                "Multiple differing label-anchored UTR candidates — running procedural classifier"
            );

            // Build UtrCandidate list preserving byte-position for context windowing.
            let candidates: Vec<utr_classifier::UtrCandidate> = label_matches
                .iter()
                .map(|cap| utr_classifier::UtrCandidate {
                    utr: cap[2].to_string(),
                    label: cap[1].to_string(),
                    match_start: cap.get(0).map(|m| m.start()).unwrap_or(0),
                })
                .collect();

            return match utr_classifier::classify_candidates(&candidates, &raw_text) {
                utr_classifier::ClassifierResult::Predicted { utr, label, score_gap } => {
                    tracing::info!(
                        utr,
                        matched_label = label,
                        score_gap,
                        candidate_count,
                        "UTR classifier resolved ambiguity — extracted UTR (MEDIUM confidence)"
                    );
                    OcrOutcome::Extracted {
                        utr,
                        // Downgraded from HIGH: classifier was needed, so flag
                        // for lighter review rather than full manual review.
                        confidence: "MEDIUM".to_string(),
                        matched_label: Some(label),
                        raw_text,
                    }
                }
                utr_classifier::ClassifierResult::Ambiguous { top_candidates } => {
                    tracing::info!(
                        candidate_count = top_candidates.len(),
                        top_candidates = ?top_candidates,
                        "UTR classifier scores too close — flagging for admin review"
                    );
                    OcrOutcome::NotFound { raw_text }
                }
            };
        }
    }

    // No label match — try standalone 12-digit fallback.
    let standalone_matches: Vec<_> = STANDALONE_PATTERN.captures_iter(&raw_text).collect();
    let mut unique_standalone = std::collections::HashSet::new();
    for cap in &standalone_matches {
        unique_standalone.insert(cap[1].to_string());
    }

    match unique_standalone.len() {
        1 => {
            let utr = unique_standalone.into_iter().next().unwrap();
            tracing::info!(utr, "OCR extracted UTR (MEDIUM confidence, standalone)");
            OcrOutcome::Extracted {
                utr,
                confidence: "MEDIUM".to_string(),
                matched_label: None,
                raw_text,
            }
        }
        n => {
            tracing::info!(
                standalone_count = n,
                "No unambiguous UTR found via standalone fallback"
            );
            OcrOutcome::NotFound { raw_text }
        }
    }
}

// ── Independent Full OCR Result ───────────────────────────────────────────────

#[derive(Debug)]
pub struct ProcessedOcr {
    pub utr_outcome: OcrOutcome,
    pub date_result: DateVerificationResult,
}

/// Run full OCR pipeline extracting BOTH UTR and Date independently (mutually exclusive).
/// Neither UTR extraction nor Date verification can fail or block the other.
pub fn run_full_ocr_pipeline(
    screenshot_path: &str,
    submission_time: chrono::DateTime<chrono::Utc>,
    max_age_hours: i64,
) -> ProcessedOcr {
    let outcome = run_ocr_pipeline(screenshot_path);
    let raw_text = match &outcome {
        OcrOutcome::Extracted { raw_text, .. } => raw_text.as_str(),
        OcrOutcome::NotFound { raw_text } => raw_text.as_str(),
        OcrOutcome::PipelineError { .. } => "",
    };

    let date_result = if !raw_text.is_empty() {
        verify_transaction_date(raw_text, submission_time, max_age_hours)
    } else {
        DateVerificationResult {
            extracted_date: None,
            extracted_time: None,
            status: DateStatus::Undetected,
            difference_hours: None,
        }
    };

    ProcessedOcr {
        utr_outcome: outcome,
        date_result,
    }
}
