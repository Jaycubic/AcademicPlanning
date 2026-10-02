// rust-masterclass-service/src/utr_classifier.rs
//
// Procedural UTR Candidate Classifier
// ─────────────────────────────────────
// Invoked ONLY when Tesseract finds 2+ *differing* 12-digit UTR candidates
// across multiple label anchors (the "Multiple differing label-anchored UTR
// candidates" log line).
//
// Design: pure feature-scoring — no neural networks.
//   1. Label base weight   — loaded from training_data/utr_examples.json
//   2. Context keyword bonus — positive (payment/NEFT/success) / negative (order/merchant)
//   3. Position bonus       — first-appearing label gets a small lift
//
// The JSON is embedded at compile time via include_str! so there is zero
// runtime I/O.  Weights are tuned from the annotated examples in the same
// JSON file.  Add more examples there and re-tune weights to improve accuracy.
//
// Self-test: on first use, the classifier runs every training example through
// itself and logs accuracy, giving instant feedback after a weight change.

use serde::Deserialize;
use std::collections::HashMap;
use std::sync::LazyLock;

// ── Training-data schema ───────────────────────────────────────────────────────

#[derive(Debug, Deserialize, Clone)]
pub struct ContextKeywords {
    pub positive: HashMap<String, i32>,
    pub negative: HashMap<String, i32>,
}

#[derive(Debug, Deserialize, Clone)]
#[allow(dead_code)]
pub struct TrainingExample {
    pub description: String,
    pub candidates: Vec<String>,
    pub labels: Vec<String>,
    pub correct_utr: String,
    #[serde(default)]
    #[allow(dead_code)]
    pub notes: String,
}

#[derive(Debug, Deserialize, Clone)]
pub struct ClassifierConfig {
    pub label_weights: HashMap<String, i32>,
    pub context_keywords: ContextKeywords,
    pub position_first_bonus: i32,
    pub min_score_gap_to_decide: f64,
    pub training_examples: Vec<TrainingExample>,
}

// ── Embedded training data (compile-time include) ─────────────────────────────

static CLASSIFIER: LazyLock<ClassifierConfig> = LazyLock::new(|| {
    let json_str = include_str!("utr_examples.json");
    match serde_json::from_str::<ClassifierConfig>(json_str) {
        Ok(cfg) => {
            let total = cfg.training_examples.len();
            if total > 0 {
                let (correct, ambiguous_correct) = self_test(&cfg);
                let accuracy = (correct as f64 / total as f64) * 100.0;
                tracing::info!(
                    total_examples = total,
                    correct,
                    accuracy_pct = format!("{:.1}", accuracy),
                    ambiguous_handled_correctly = ambiguous_correct,
                    label_weights_loaded = cfg.label_weights.len(),
                    min_score_gap = cfg.min_score_gap_to_decide,
                    "UTR classifier self-test complete"
                );
            } else {
                tracing::info!(
                    label_weights_loaded = cfg.label_weights.len(),
                    "UTR classifier loaded (no training examples to self-test)"
                );
            }
            cfg
        }
        Err(e) => {
            tracing::warn!(
                error = %e,
                "Failed to parse UTR classifier JSON — falling back to hardcoded defaults"
            );
            hardcoded_defaults()
        }
    }
});

// ── Self-test ─────────────────────────────────────────────────────────────────

/// Run every training example through the classifier and return
/// (correctly_predicted_count, ambiguous_examples_correctly_not_decided).
fn self_test(cfg: &ClassifierConfig) -> (usize, usize) {
    let mut correct = 0usize;
    let mut ambiguous_correct = 0usize;

    for ex in &cfg.training_examples {
        // Build synthetic candidates from the example (no real position data, use offset 0+i*50)
        let candidates: Vec<UtrCandidate> = ex
            .candidates
            .iter()
            .zip(ex.labels.iter())
            .enumerate()
            .map(|(i, (utr, label))| UtrCandidate {
                utr: utr.clone(),
                label: label.clone(),
                match_start: i * 50, // synthetic position
            })
            .collect();

        // Training examples don't carry full OCR text; use empty string for context scoring
        let result = classify_with_config(&candidates, "", cfg);

        let is_ambiguous_example = ex.correct_utr == "AMBIGUOUS";

        match result {
            ClassifierResult::Predicted { ref utr, .. } => {
                if is_ambiguous_example {
                    tracing::warn!(
                        description = ex.description,
                        predicted = utr,
                        "Self-test FAIL: classifier decided on an example marked AMBIGUOUS"
                    );
                } else if utr == &ex.correct_utr {
                    correct += 1;
                } else {
                    tracing::warn!(
                        description = ex.description,
                        expected = ex.correct_utr,
                        got = utr,
                        "Self-test FAIL: wrong UTR predicted"
                    );
                }
            }
            ClassifierResult::Ambiguous { .. } => {
                if is_ambiguous_example {
                    ambiguous_correct += 1;
                    correct += 1; // ambiguous-marked examples count as correct when undecided
                } else {
                    tracing::warn!(
                        description = ex.description,
                        expected = ex.correct_utr,
                        "Self-test FAIL: classifier returned Ambiguous on a decidable example"
                    );
                }
            }
        }
    }

    (correct, ambiguous_correct)
}

// ── Hardcoded fallback ─────────────────────────────────────────────────────────

fn hardcoded_defaults() -> ClassifierConfig {
    let label_weights: HashMap<String, i32> = [
        ("UTR", 100), ("UTR No", 100), ("UTR No.", 100),
        ("UPI Ref", 92), ("UPI Reference", 92), ("UPI Ref No", 92),
        ("UPI Transaction ID", 88), ("UPI Txn ID", 88),
        ("RRN", 85), ("RRN No", 85),
        ("Transaction ID", 80), ("Google Txn ID", 80), ("Google Transaction ID", 80),
        ("Txn ID", 78),
        ("Bank Ref", 70), ("Bank Reference", 70), ("Bank Ref No", 70),
        ("IMPS Ref", 68), ("IMPS", 65),
        ("Reference ID", 60), ("Ref ID", 60),
        ("Ref No", 58), ("Reference No", 58),
        ("Payment ID", 45), ("Transfer ID", 40),
        ("Order ID", 18), ("Order No", 16),
        ("Merchant Ref", 14), ("ID", 8),
    ]
    .iter()
    .map(|(k, v)| (k.to_string(), *v))
    .collect();

    let positive: HashMap<String, i32> = [
        ("success", 15), ("successful", 15), ("completed", 12), ("approved", 12),
        ("debited", 14), ("credited", 14), ("sent", 10), ("received", 10),
        ("transfer", 10), ("neft", 20), ("rtgs", 20), ("imps", 20),
        ("upi", 18), ("payment", 10), ("transaction", 10), ("bank", 8),
        ("paid", 10), ("debit", 10), ("credit", 10), ("beneficiary", 8),
    ]
    .iter()
    .map(|(k, v)| (k.to_string(), *v))
    .collect();

    let negative: HashMap<String, i32> = [
        ("order", -10), ("merchant", -14), ("shop", -10), ("store", -10),
        ("invoice", -12), ("cart", -10), ("item", -6), ("product", -6),
        ("delivery", -8), ("shipment", -8), ("booking", -8),
    ]
    .iter()
    .map(|(k, v)| (k.to_string(), *v))
    .collect();

    ClassifierConfig {
        label_weights,
        context_keywords: ContextKeywords { positive, negative },
        position_first_bonus: 12,
        min_score_gap_to_decide: 22.0,
        training_examples: vec![],
    }
}

// ── Public types ───────────────────────────────────────────────────────────────

/// A single label-anchored UTR candidate extracted by the regex in ocr.rs.
#[derive(Debug, Clone)]
pub struct UtrCandidate {
    /// The 12-digit UTR string.
    pub utr: String,
    /// The raw label text captured by the regex (e.g. "Transaction ID", "UTR No.").
    pub label: String,
    /// Byte offset of the full regex match start inside raw_text.
    /// Used for position scoring and context-window extraction.
    pub match_start: usize,
}

/// Outcome of the classifier for a set of ambiguous candidates.
#[derive(Debug)]
pub enum ClassifierResult {
    /// The classifier is confident enough to name one UTR.
    Predicted {
        utr: String,
        label: String,
        /// Difference in score between best and second-best candidate.
        score_gap: f64,
    },
    /// Scores are too close — do not guess; send to admin review.
    Ambiguous {
        /// Top-scoring candidates in ranked order (best first).
        top_candidates: Vec<String>,
    },
}

// ── Label normalisation ────────────────────────────────────────────────────────

/// Strip trailing punctuation and common suffixes so we can do fuzzy weight lookup.
/// e.g. "UTR No."  → "UTR No"
///      "UPI Ref No." → "UPI Ref No"
///      "Transacion ID" (OCR typo) → "Transacion ID" (unchanged, handled by partial match)
fn normalise_label(raw: &str) -> String {
    raw.trim()
        .trim_end_matches('.')
        .trim()
        .to_string()
}

/// Look up a label's base weight using:
///   1. Exact match (after normalise)
///   2. Case-insensitive exact match
///   3. Best partial match: key contained in label OR label contained in key
///   4. Default fallback weight = 8 (unknown label)
fn label_weight(label: &str, cfg: &ClassifierConfig) -> i32 {
    let norm = normalise_label(label);
    let norm_lower = norm.to_lowercase();

    // 1. Exact match
    if let Some(&w) = cfg.label_weights.get(&norm) {
        return w;
    }

    // 2. Case-insensitive exact match
    for (k, &v) in &cfg.label_weights {
        if k.to_lowercase() == norm_lower {
            return v;
        }
    }

    // 3. Best partial match (handles OCR typos and partial labels)
    let mut best = 0i32;
    for (k, &v) in &cfg.label_weights {
        let k_lower = k.to_lowercase();
        // Key is a substring of the label or vice-versa
        if norm_lower.contains(&k_lower) || k_lower.contains(&norm_lower) {
            if v > best {
                best = v;
            }
        }
    }
    if best > 0 {
        return best;
    }

    // 4. Default: unknown label
    8
}

// ── Context window helper ─────────────────────────────────────────────────────

/// Extract a safe UTF-8 substring of `s` starting at `start`, spanning
/// `window` bytes in each direction.  Clamps to string boundaries and
/// ensures we stay on character boundaries.
fn context_window<'a>(s: &'a str, centre: usize, window: usize) -> &'a str {
    let raw_start = centre.saturating_sub(window);
    let raw_end = (centre + window).min(s.len());

    // Walk backward to a valid char boundary for start
    let mut start = raw_start;
    while start > 0 && !s.is_char_boundary(start) {
        start -= 1;
    }

    // Walk forward to a valid char boundary for end
    let mut end = raw_end;
    while end < s.len() && !s.is_char_boundary(end) {
        end += 1;
    }

    &s[start..end]
}

// ── Scoring ───────────────────────────────────────────────────────────────────

fn score_candidate(candidate: &UtrCandidate, raw_text: &str, is_first: bool, cfg: &ClassifierConfig) -> i32 {
    let mut score: i32 = label_weight(&candidate.label, cfg);

    // Context window: ±200 bytes around the start of the regex match
    let ctx = context_window(raw_text, candidate.match_start, 200).to_lowercase();

    for (kw, &bonus) in &cfg.context_keywords.positive {
        if ctx.contains(kw.as_str()) {
            score += bonus;
        }
    }
    for (kw, &penalty) in &cfg.context_keywords.negative {
        if ctx.contains(kw.as_str()) {
            score += penalty; // penalty is already negative in the JSON
        }
    }

    // Position bonus: first label in the text gets a small lift
    if is_first {
        score += cfg.position_first_bonus;
    }

    score
}

// ── Core classification logic (testable with any config) ─────────────────────

fn classify_with_config(
    candidates: &[UtrCandidate],
    raw_text: &str,
    cfg: &ClassifierConfig,
) -> ClassifierResult {
    if candidates.is_empty() {
        return ClassifierResult::Ambiguous { top_candidates: vec![] };
    }

    if candidates.len() == 1 {
        return ClassifierResult::Predicted {
            utr: candidates[0].utr.clone(),
            label: candidates[0].label.clone(),
            score_gap: 999.0,
        };
    }

    // Aggregate scores per unique UTR.
    // If the same 12-digit value appears under multiple labels, sum the scores
    // so agreeing labels reinforce each other; keep the highest-scoring label name.
    let mut utr_scores: HashMap<String, (i32, String)> = HashMap::new();
    let first_utr = &candidates[0].utr;

    for (i, candidate) in candidates.iter().enumerate() {
        let is_first = i == 0 || &candidate.utr == first_utr; // any occurrence of the first UTR
        let s = score_candidate(candidate, raw_text, is_first, cfg);

        let entry = utr_scores
            .entry(candidate.utr.clone())
            .or_insert((0, candidate.label.clone()));

        entry.0 += s;

        // Replace stored label if this occurrence scored higher on its own
        if s > label_weight(&entry.1, cfg) {
            entry.1 = candidate.label.clone();
        }
    }

    // Rank by score descending
    let mut ranked: Vec<(String, i32, String)> = utr_scores
        .into_iter()
        .map(|(utr, (score, label))| (utr, score, label))
        .collect();
    ranked.sort_by(|a, b| b.1.cmp(&a.1));

    tracing::debug!(
        scored = ?ranked
            .iter()
            .map(|(u, s, l)| format!("{} [{}] score={}", u, l, s))
            .collect::<Vec<_>>(),
        "UTR classifier scored candidates"
    );

    let (best_utr, best_score, best_label) = &ranked[0];
    let second_score = ranked.get(1).map(|(_, s, _)| *s).unwrap_or(0);
    let gap = (*best_score - second_score) as f64;

    if gap >= cfg.min_score_gap_to_decide {
        ClassifierResult::Predicted {
            utr: best_utr.clone(),
            label: best_label.clone(),
            score_gap: gap,
        }
    } else {
        ClassifierResult::Ambiguous {
            top_candidates: ranked.into_iter().map(|(u, _, _)| u).collect(),
        }
    }
}

// ── Public entry point ────────────────────────────────────────────────────────

/// Classify a slice of label-anchored UTR candidates.
///
/// Called from `ocr::extract_utr` when 2+ *different* 12-digit values are
/// found.  Returns [`ClassifierResult::Predicted`] when the score gap
/// exceeds the configured threshold, otherwise [`ClassifierResult::Ambiguous`].
pub fn classify_candidates(candidates: &[UtrCandidate], raw_text: &str) -> ClassifierResult {
    // Ensure classifier is initialised (lazy — first call only)
    let cfg = &*CLASSIFIER;
    classify_with_config(candidates, raw_text, cfg)
}
