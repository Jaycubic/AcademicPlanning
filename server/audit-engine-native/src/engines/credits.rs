// src/engines/credits.rs
//
// Credits Audit Engine — Wave 5 (Undergraduate, Year 4 / Year 3 exit only)
//
// Node.js is responsible for:
//   • All DB queries (DegreeProgressAudit, FourthYearStudentData)
//   • Determining batch-specific thresholds (major_req, minor_req)
//   • Applying the Year-4 gate (passing in the correct student subset)
//   • Upserting the returned shortfalls
//
// This engine does:
//   1. Parse raw DegreeProgressAudit records (one row per course per student)
//   2. For each student — in parallel via Rayon:
//      a. De-duplicate courses by identity key (my_term|course_code|course_title|course_connection_id)
//      b. Skip manual_override = true courses
//      c. Sum credits by discipline_req_shortname:
//           mjco / mjel  → major_earned_credits
//           mnco / mnel  → minor_earned_credits
//   3. Flag students below threshold → return separate major / minor shortfall lists

use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

// ── Input types ───────────────────────────────────────────────────────────────

/// One row from DegreeProgressAudit (raw Sequelize output).
/// Only the fields needed for Credits Audit are included.
#[derive(Deserialize, Clone)]
pub struct CreditRecord {
    pub student_id:              String,
    pub student_name:            Option<String>,
    pub major:                   Option<String>,
    pub minor:                   Option<String>,
    /// The term identifier — part of the de-dup identity key
    pub my_term:                 Option<String>,
    pub course_code:             Option<String>,
    pub course_title:            Option<String>,
    pub course_connection_id:    Option<String>,
    /// Credits earned for this course row — None / null = skip
    pub course_credits_earned:   Option<f64>,
    /// Classification: mjco | mjel | mnco | mnel | other
    pub discipline_req_shortname: Option<String>,
    /// If true → exclude from ALL credit calculations
    pub manual_override:         Option<bool>,
}

#[derive(Deserialize)]
pub struct CreditsParams {
    /// Human label of the semester being audited ("Sem 8", "Sem 6", …)
    pub semester:    String,
    /// Minimum Major earned credits required (e.g. 66 for UGLE2022 Sem 8)
    pub major_req:   f64,
    /// Minimum Minor earned credits required (e.g. 31 for UGLE2022 Sem 8)
    pub minor_req:   f64,
}

// ── Output types ──────────────────────────────────────────────────────────────

#[derive(Serialize, Debug)]
pub struct MajorCreditShortfall {
    pub student_id:           String,
    pub student_name:         String,
    pub major:                String,
    pub minor:                String,
    pub major_earned_credits: f64,
    pub minor_earned_credits: f64,
    pub total_earned_credits: f64,
    pub semester:             String,
}

#[derive(Serialize, Debug)]
pub struct MinorCreditShortfall {
    pub student_id:           String,
    pub student_name:         String,
    pub major:                String,
    pub minor:                String,
    pub minor_earned_credits: f64,
    pub major_earned_credits: f64,
    pub total_earned_credits: f64,
    pub semester:             String,
}

#[derive(Serialize)]
pub struct CreditsResult {
    pub major_shortfalls:  Vec<MajorCreditShortfall>,
    pub minor_shortfalls:  Vec<MinorCreditShortfall>,
    /// All students processed (for stats)
    pub total_students:    usize,
}

// ── Per-student compiled state ────────────────────────────────────────────────

struct StudentCreditState {
    student_name:         String,
    major:                String,
    minor:                String,
    major_earned_credits: f64,
    minor_earned_credits: f64,
    /// Set of identity keys already processed — prevents double-counting retakes
    processed_identities: HashSet<String>,
}

impl StudentCreditState {
    fn new(name: String, major: String, minor: String) -> Self {
        Self {
            student_name:         name,
            major,
            minor,
            major_earned_credits: 0.0,
            minor_earned_credits: 0.0,
            processed_identities: HashSet::new(),
        }
    }

    fn total_earned_credits(&self) -> f64 {
        self.major_earned_credits + self.minor_earned_credits
    }
}

// ── String helpers ────────────────────────────────────────────────────────────

fn clean_text(s: &Option<String>) -> String {
    s.as_deref().unwrap_or("").trim().to_string()
}

/// Build the de-duplication identity key for one course row.
fn identity_key(r: &CreditRecord) -> String {
    format!(
        "{}|{}|{}|{}",
        clean_text(&r.my_term),
        clean_text(&r.course_code),
        clean_text(&r.course_title),
        clean_text(&r.course_connection_id),
    )
}

// ── Build per-student credit state (single-threaded scan) ────────────────────

fn build_student_states(records: &[CreditRecord]) -> HashMap<String, StudentCreditState> {
    let mut map: HashMap<String, StudentCreditState> =
        HashMap::with_capacity(512);

    for r in records {
        // STEP 1: credits must be present and non-zero
        let credits = match r.course_credits_earned {
            Some(c) if c > 0.0 => c,
            _ => continue,
        };

        // STEP 3: skip manual_override = true
        if r.manual_override == Some(true) {
            continue;
        }

        // Ensure student entry exists
        let state = map.entry(r.student_id.clone()).or_insert_with(|| {
            StudentCreditState::new(
                clean_text(&r.student_name),
                clean_text(&r.major),
                clean_text(&r.minor),
            )
        });

        // STEP 2: de-duplicate by identity key
        let key = identity_key(r);
        if !state.processed_identities.insert(key) {
            continue; // already counted
        }

        // STEP 4: classify by discipline_req_shortname
        let shortname = r
            .discipline_req_shortname
            .as_deref()
            .unwrap_or("")
            .trim()
            .to_lowercase();

        match shortname.as_str() {
            "mjco" | "mjel" => state.major_earned_credits += credits,
            "mnco" | "mnel" => state.minor_earned_credits += credits,
            _ => {} // other categories not counted in this audit
        }
    }

    map
}

// ── Public entry point ────────────────────────────────────────────────────────

pub fn run(
    records_json: &str,
    params_json:  &str,
) -> Result<String, Box<dyn std::error::Error + Send + Sync>> {
    let records: Vec<CreditRecord> = serde_json::from_str(records_json)?;
    let params:  CreditsParams     = serde_json::from_str(params_json)?;

    // Build per-student credit totals (single-threaded O(n) scan)
    let student_states = build_student_states(&records);
    let total_students  = student_states.len();

    // Parallel shortfall evaluation across all students
    let entries: Vec<(&String, &StudentCreditState)> = student_states.iter().collect();

    let results: Vec<(Option<MajorCreditShortfall>, Option<MinorCreditShortfall>)> =
        entries
            .par_iter()
            .map(|(sid, state)| {
                let total = state.total_earned_credits();

                // Major shortfall check
                let major_sf = if state.major_earned_credits < params.major_req {
                    Some(MajorCreditShortfall {
                        student_id:           sid.to_string(),
                        student_name:         state.student_name.clone(),
                        major:                state.major.clone(),
                        minor:                state.minor.clone(),
                        major_earned_credits: state.major_earned_credits,
                        minor_earned_credits: state.minor_earned_credits,
                        total_earned_credits: total,
                        semester:             params.semester.clone(),
                    })
                } else {
                    None
                };

                // Minor shortfall check
                let minor_sf = if state.minor_earned_credits < params.minor_req {
                    Some(MinorCreditShortfall {
                        student_id:           sid.to_string(),
                        student_name:         state.student_name.clone(),
                        major:                state.major.clone(),
                        minor:                state.minor.clone(),
                        minor_earned_credits: state.minor_earned_credits,
                        major_earned_credits: state.major_earned_credits,
                        total_earned_credits: total,
                        semester:             params.semester.clone(),
                    })
                } else {
                    None
                };

                (major_sf, minor_sf)
            })
            .collect();

    let mut major_shortfalls: Vec<MajorCreditShortfall> = Vec::new();
    let mut minor_shortfalls: Vec<MinorCreditShortfall> = Vec::new();

    for (maj, min) in results {
        if let Some(sf) = maj { major_shortfalls.push(sf); }
        if let Some(sf) = min { minor_shortfalls.push(sf); }
    }

    // Sort by student_id for deterministic output
    major_shortfalls.sort_by(|a, b| a.student_id.cmp(&b.student_id));
    minor_shortfalls.sort_by(|a, b| a.student_id.cmp(&b.student_id));

    Ok(serde_json::to_string(&CreditsResult {
        major_shortfalls,
        minor_shortfalls,
        total_students,
    })?)
}
