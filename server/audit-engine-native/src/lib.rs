// audit-engine-native/src/lib.rs
// NAPI-RS entry point.
// Exports one function per audit engine trigger.
// Wave 1: CGPA + Sports.  Remaining engines added in subsequent waves.
//
// THREAD MODEL:
//   Each exported function is synchronous from Node.js perspective.
//   Heavy computation runs on a bounded Rayon pool (8 threads, capped at
//   half the 16-core host) so it does not compete with Sequelize I/O threads.
//   Typical CGPA run: ~50–300 ms for 500 students vs several seconds in JS.

#![deny(clippy::all)]

mod engines;

use napi_derive::napi;
use once_cell::sync::Lazy;

// ── Shared Rayon thread pool (8 of 16 cores, leaving room for Node + PG) ─────
static POOL: Lazy<rayon::ThreadPool> = Lazy::new(|| {
    rayon::ThreadPoolBuilder::new()
        .num_threads(8)
        .thread_name(|i| format!("audit-rayon-{i}"))
        .build()
        .expect("Failed to initialise Rayon thread pool for audit engine")
});

// ── Wave 1: CGPA ──────────────────────────────────────────────────────────────

/// Run the CGPA shortfall audit entirely in Rust.
///
/// # Arguments
/// * `records_json`  – `JSON.stringify(audits)` from Sequelize findAll
///                     Fields: student_id, student_name, cumulative_gpa,
///                             my_term, course_offering_id, term_name
/// * `params_json`   – `JSON.stringify({ batch })`
///
/// # Returns
/// JSON string: `[{ student_id, student_name, gpa, period, academic_year }]`
#[napi]
pub fn run_cgpa_audit(records_json: String, params_json: String) -> napi::Result<String> {
    POOL.install(|| engines::cgpa::run(&records_json, &params_json))
        .map_err(|e| napi::Error::from_reason(e.to_string()))
}

// ── Wave 1: Sports ────────────────────────────────────────────────────────────

/// Run the Sports shortfall audit entirely in Rust.
///
/// # Arguments
/// * `audits_json`       – sports-filtered DegreeProgressAudit rows
/// * `all_students_json` – all active students for this batch (year2+ only;
///                         pass `"[]"` for the year-1 fail-only scan)
/// * `params_json`       – `JSON.stringify({ year_context, ... })`
///   - year1:    `{ year_context:"year1", max_my_term:1|2, normalized_year, period }`
///   - standard: `{ year_context:"standard", normalized_year, is_year1_completed }`
///
/// # Returns
/// JSON string: `[{ student_id, student_name, shortfall_details, count_passed }]`
#[napi]
pub fn run_sports_audit(
    audits_json: String,
    all_students_json: String,
    params_json: String,
) -> napi::Result<String> {
    POOL.install(|| engines::sports::run(&audits_json, &all_students_json, &params_json))
        .map_err(|e| napi::Error::from_reason(e.to_string()))
}
