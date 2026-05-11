// audit-engine-native/src/lib.rs
// NAPI-RS entry point.
// Exports one function per audit engine trigger.
// Wave 1: CGPA + Sports.  Wave 2: Foundation Core, Experiential Learning, Specialization.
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
///   - year1:    `{ year_context:"year1", max_my_term:1|2, normalized_year }`
///   - standard: `{ year_context:"standard", normalized_year, is_year1_completed,
///                  required_passes }`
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

// ── Wave 2: Foundation Core ───────────────────────────────────────────────────

/// Run the Foundation Core shortfall audit entirely in Rust.
///
/// # Arguments
/// * `records_json` – `JSON.stringify(audits)` — all batch records
///                    Fields: student_id, student_name, course_code,
///                            course_offering_id, grade_result, grade,
///                            my_term, pe_group_name
/// * `params_json`  – `JSON.stringify({ m1_courses, m2_courses,
///                    target_my_term, user_period, batch })`
///
/// # Returns
/// JSON string: `[{ student_id, student_name, period,
///                  missing_courses, failed_courses }]`
#[napi]
pub fn run_foundation_core_audit(
    records_json: String,
    params_json: String,
) -> napi::Result<String> {
    POOL.install(|| engines::foundation_core::run(&records_json, &params_json))
        .map_err(|e| napi::Error::from_reason(e.to_string()))
}

// ── Wave 2: Experiential Learning ─────────────────────────────────────────────

/// Run the Experiential Learning shortfall audit entirely in Rust.
///
/// # Arguments
/// * `audit_records_json`  – EL-filtered DegreeProgressAudit rows
///                           (pe_group_name ILIKE '%Experiential Learning%')
/// * `students_json`       – all active students roster for this batch
/// * `progress_map_json`   – `JSON.stringify({ [studentId]: maxTerm })`
/// * `params_json`         – `JSON.stringify({ is_ug, all_mandatory,
///                           ug_programs, normalized_year, batch, batch_type })`
///
/// # Returns
/// JSON string: `[{ student_id, student_name, year_level, batch_type,
///                  missing_programs, failed_programs }]`
#[napi]
pub fn run_experiential_learning_audit(
    audit_records_json: String,
    students_json: String,
    progress_map_json: String,
    params_json: String,
) -> napi::Result<String> {
    POOL.install(|| {
        engines::experiential_learning::run(
            &audit_records_json,
            &students_json,
            &progress_map_json,
            &params_json,
        )
    })
    .map_err(|e| napi::Error::from_reason(e.to_string()))
}

// ── Wave 2: Specialization ────────────────────────────────────────────────────

/// Run the Specialization shortfall audit for ONE semester in Rust.
///
/// Called once per semester inside the existing outer mandate-accumulation
/// loop in Node.js.  Each call receives the pre-accumulated mandate snapshot
/// for that semester, so mandate DB fetches stay entirely in Node.js.
///
/// # Arguments
/// * `records_json` – all DegreeProgressAudit rows for the batch
///                    Fields: student_id, student_name, major, minor,
///                            course_code, grade_result, grade
/// * `params_json`  – `JSON.stringify({
///                    study_abroad_map,   // { studentId: [cleared_codes] }
///                    major_neg_map,      // { major: { code: [replacements] } }
///                    minor_neg_map,      // { minor: { code: [replacements] } }
///                    core_prereq_map,    // { "spec|cat": [MjCo/MnCo codes] }
///                    mandate_map,        // accumulated { "spec|cat": [codes] }
///                    current_sem         // e.g. "Sem 3"
///                    })`
///
/// # Returns
/// JSON string: `{ major_shortfalls: [...], minor_shortfalls: [...] }`
#[napi]
pub fn run_specialization_audit(
    records_json: String,
    params_json: String,
) -> napi::Result<String> {
    POOL.install(|| engines::specialization::run(&records_json, &params_json))
        .map_err(|e| napi::Error::from_reason(e.to_string()))
}

// ── Wave 3: UoK ───────────────────────────────────────────────────────────────

#[napi]
pub fn run_uok_audit(
    records_json: String,
    params_json: String,
) -> napi::Result<String> {
    POOL.install(|| engines::uok::run(&records_json, &params_json))
        .map_err(|e| napi::Error::from_reason(e.to_string()))
}

// ── Wave 3: Others Shortfall ──────────────────────────────────────────────────

#[napi]
pub fn run_others_shortfall_audit(
    records_json: String,
    params_json: String,
) -> napi::Result<String> {
    POOL.install(|| engines::others_shortfall::run(&records_json, &params_json))
        .map_err(|e| napi::Error::from_reason(e.to_string()))
}

// ── Wave 4: PG Controllers ────────────────────────────────────────────────────

#[napi]
pub fn run_pg_cgpa_audit(
    records_json: String,
    params_json: String,
) -> napi::Result<String> {
    POOL.install(|| engines::pg_cgpa::run(&records_json, &params_json))
        .map_err(|e| napi::Error::from_reason(e.to_string()))
}

#[napi]
pub fn run_pg_global_mandate_audit(
    records_json: String,
    students_json: String,
    params_json: String,
) -> napi::Result<String> {
    POOL.install(|| engines::pg_global_mandate::run(&records_json, &students_json, &params_json))
        .map_err(|e| napi::Error::from_reason(e.to_string()))
}

// ── Wave 5: Credits Audit (UG graduating year — Year 4 / Year 3 exit) ────────

/// Run the Credits Audit for Major and Minor earned credits.
///
/// # Arguments
/// * `records_json` – `JSON.stringify(audits)` — DegreeProgressAudit rows,
///                    already pre-filtered to the eligible student set by Node.js
///                    (Year-4 gate applied before calling this function).
///                    Required fields per row:
///                      student_id, student_name, major, minor,
///                      my_term, course_code, course_title, course_connection_id,
///                      course_credits_earned, discipline_req_shortname,
///                      manual_override
/// * `params_json`  – `JSON.stringify({
///                      semester,   // e.g. "Sem 8"
///                      major_req,  // e.g. 66
///                      minor_req,  // e.g. 31
///                    })`
///
/// # Returns
/// JSON string: `{
///   major_shortfalls: [{ student_id, student_name, major, minor,
///                        major_earned_credits, minor_earned_credits,
///                        total_earned_credits, semester }],
///   minor_shortfalls: [{ student_id, student_name, major, minor,
///                        minor_earned_credits, major_earned_credits,
///                        total_earned_credits, semester }],
///   total_students: number
/// }`
#[napi]
pub fn run_credits_audit(
    records_json: String,
    params_json:  String,
) -> napi::Result<String> {
    POOL.install(|| engines::credits::run(&records_json, &params_json))
        .map_err(|e| napi::Error::from_reason(e.to_string()))
}
