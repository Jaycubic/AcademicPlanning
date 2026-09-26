// rust-masterclass-service/src/ocr.rs
// Phase 4 — OCR pipeline: image preprocessing via `image`/`imageproc`,
// Tesseract CLI shelled out via std::process::Command, UTR regex extraction.
// All functions here are designed to be called inside tokio::task::spawn_blocking.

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

/// Label-anchored: UTR/UPI Ref/RRN/Ref ID followed within 20 chars by a 12-digit run.
static LABEL_PATTERN: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)(UTR|UPI\s*Ref\s*No\.?|RRN|Ref\s*ID)\D{0,20}(\d{12})").unwrap()
});

/// Fallback: any standalone 12-digit run (word-boundary delimited).
static STANDALONE_PATTERN: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\b(\d{12})\b").unwrap()
});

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
    PipelineError { message: String },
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
