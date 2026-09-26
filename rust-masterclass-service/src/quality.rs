// rust-masterclass-service/src/quality.rs
// Synchronous Image Quality Gate for MasterClass payment screenshots.
// Evaluates dimensions, format, file size, brightness, contrast, and sharpness.

use image::GenericImageView;
use crate::config::Config;

#[derive(Debug, Clone)]
pub struct QualityConfig {
    pub min_width: u32,
    pub min_height: u32,
    pub min_file_size_bytes: usize,
    pub max_file_size_bytes: usize,
    pub min_brightness: f64,
    pub max_brightness: f64,
    pub min_contrast: f64,
    pub min_sharpness: f64,
}

impl Default for QualityConfig {
    fn default() -> Self {
        Self {
            min_width: 480,
            min_height: 800,
            min_file_size_bytes: 15 * 1024,
            max_file_size_bytes: 8 * 1024 * 1024,
            min_brightness: 15.0,
            max_brightness: 240.0,
            min_contrast: 15.0,
            min_sharpness: 80.0,
        }
    }
}

impl QualityConfig {
    pub fn from_app_config(cfg: &Config) -> Self {
        Self {
            min_width: cfg.quality_min_width,
            min_height: cfg.quality_min_height,
            min_file_size_bytes: cfg.quality_min_file_size_bytes,
            max_file_size_bytes: cfg.quality_max_file_size_bytes,
            min_brightness: cfg.quality_min_brightness,
            max_brightness: cfg.quality_max_brightness,
            min_contrast: cfg.quality_min_contrast,
            min_sharpness: cfg.quality_min_sharpness,
        }
    }
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct QualityChecks {
    pub width: u32,
    pub height: u32,
    pub brightness: f64,
    pub contrast: f64,
    pub sharpness: f64,
    pub file_size_kb: usize,
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct QualityResult {
    pub passed: bool,
    pub reasons: Vec<String>,
    pub width: u32,
    pub height: u32,
    pub file_size_bytes: usize,
    pub brightness: f64,
    pub contrast: f64,
    pub sharpness: f64,
    pub format: Option<String>,
}

impl QualityResult {
    #[allow(dead_code)]
    pub fn fail(reasons: Vec<String>, file_size_bytes: usize) -> Self {
        Self {
            passed: false,
            reasons,
            width: 0,
            height: 0,
            file_size_bytes,
            brightness: 0.0,
            contrast: 0.0,
            sharpness: 0.0,
            format: None,
        }
    }

    pub fn to_checks(&self) -> QualityChecks {
        QualityChecks {
            width: self.width,
            height: self.height,
            brightness: (self.brightness * 10.0).round() / 10.0,
            contrast: (self.contrast * 10.0).round() / 10.0,
            sharpness: (self.sharpness * 10.0).round() / 10.0,
            file_size_kb: self.file_size_bytes / 1024,
        }
    }
}

/// Runs the 6 deterministic quality checks against the raw screenshot bytes.
pub fn check_quality(bytes: &[u8], cfg: &QualityConfig) -> QualityResult {
    let file_size_bytes = bytes.len();
    let mut reasons = Vec::new();

    // 1. File size check on raw bytes
    if file_size_bytes < cfg.min_file_size_bytes {
        reasons.push(format!(
            "The image file size is too small ({}KB). Please upload a complete screenshot.",
            file_size_bytes / 1024
        ));
    }
    if file_size_bytes > cfg.max_file_size_bytes {
        reasons.push(format!(
            "The image file size exceeds the {}MB limit. Please upload a standard screenshot.",
            cfg.max_file_size_bytes / (1024 * 1024)
        ));
    }

    // 2. Format verification via image::guess_format
    let guessed_format = match image::guess_format(bytes) {
        Ok(fmt) => match fmt {
            image::ImageFormat::Jpeg => Some("jpg".to_string()),
            image::ImageFormat::Png => Some("png".to_string()),
            image::ImageFormat::WebP => Some("webp".to_string()),
            _ => {
                reasons.push("Only JPEG, PNG, or WEBP image formats are supported.".into());
                None
            }
        },
        Err(_) => {
            reasons.push("That doesn't look like a valid image file.".into());
            None
        }
    };

    // 3. Decode image from memory
    let img = match image::load_from_memory(bytes) {
        Ok(i) => i,
        Err(_) => {
            if reasons.is_empty() {
                reasons.push("That doesn't look like a valid image file.".into());
            }
            return QualityResult {
                passed: false,
                reasons,
                width: 0,
                height: 0,
                file_size_bytes,
                brightness: 0.0,
                contrast: 0.0,
                sharpness: 0.0,
                format: guessed_format,
            };
        }
    };

    // 4. Dimensions check
    let (width, height) = img.dimensions();
    let min_dim = std::cmp::min(width, height);
    let max_dim = std::cmp::max(width, height);
    if min_dim < cfg.min_width || max_dim < cfg.min_height {
        reasons.push(format!(
            "Image resolution is too low ({}×{}). Minimum {}×{} is required.",
            width, height, cfg.min_width, cfg.min_height
        ));
    }

    // 5. Downscale for fast statistical analysis (800x800 triangle filter)
    let small = img.resize(800, 800, image::imageops::FilterType::Triangle);
    let gray = small.to_luma8();

    // 6. Brightness and contrast (mean and standard deviation)
    let (brightness, contrast) = mean_and_stddev(&gray);

    if brightness < cfg.min_brightness {
        reasons.push("This image looks too dark — increase your screen brightness and try again.".into());
    } else if brightness > cfg.max_brightness {
        reasons.push("This image looks overexposed or too bright — please capture a clearer screenshot.".into());
    }

    if contrast < cfg.min_contrast {
        reasons.push("The image lacks sufficient contrast (looks blank or washed out). Please upload a clearer screenshot.".into());
    }

    // 7. Sharpness via 3x3 Laplacian convolution variance
    let sharpness = calculate_laplacian_variance(&gray);

    if sharpness < cfg.min_sharpness {
        reasons.push("This image looks blurry — please retake a clearer screenshot.".into());
    }

    let passed = reasons.is_empty();

    QualityResult {
        passed,
        reasons,
        width,
        height,
        file_size_bytes,
        brightness,
        contrast,
        sharpness,
        format: guessed_format,
    }
}

/// Computes mean luminance and standard deviation (contrast) of an 8-bit grayscale image.
fn mean_and_stddev(gray: &image::GrayImage) -> (f64, f64) {
    let pixels = gray.as_raw();
    if pixels.is_empty() {
        return (0.0, 0.0);
    }
    let n = pixels.len() as f64;
    let sum: f64 = pixels.iter().map(|&p| p as f64).sum();
    let mean = sum / n;

    let var_sum: f64 = pixels.iter().map(|&p| {
        let diff = (p as f64) - mean;
        diff * diff
    }).sum();
    let stddev = (var_sum / n).sqrt();

    (mean, stddev)
}

/// Computes the variance of the 3x3 Laplacian convolution:
/// [  0,  1,  0 ]
/// [  1, -4,  1 ]
/// [  0,  1,  0 ]
/// Higher variance indicates sharp edges; low variance indicates blur.
fn calculate_laplacian_variance(gray: &image::GrayImage) -> f64 {
    let (width, height) = gray.dimensions();
    if width < 3 || height < 3 {
        return 0.0;
    }

    let inner_w = width - 2;
    let inner_h = height - 2;
    let total_pixels = (inner_w * inner_h) as f64;

    let mut sum = 0.0;
    let mut sum_sq = 0.0;

    let raw = gray.as_raw();
    let stride = width as usize;

    for y in 1..(height - 1) as usize {
        let row_curr = y * stride;
        let row_top = (y - 1) * stride;
        let row_bot = (y + 1) * stride;

        for x in 1..(width - 1) as usize {
            let center = raw[row_curr + x] as f64;
            let top    = raw[row_top  + x] as f64;
            let bot    = raw[row_bot  + x] as f64;
            let left   = raw[row_curr + x - 1] as f64;
            let right  = raw[row_curr + x + 1] as f64;

            let lap = top + bot + left + right - 4.0 * center;
            sum += lap;
            sum_sq += lap * lap;
        }
    }

    let mean = sum / total_pixels;
    let variance = (sum_sq / total_pixels) - (mean * mean);
    if variance < 0.0 { 0.0 } else { variance }
}
