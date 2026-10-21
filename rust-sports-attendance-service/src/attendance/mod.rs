// rust-sports-attendance-service/src/attendance/mod.rs
pub mod detector;
pub mod engine;
pub mod reader;
pub mod rebuilder;
pub mod writer;

use bigdecimal::BigDecimal;
use chrono::{NaiveDate, NaiveTime};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, sqlx::FromRow, Serialize, Deserialize)]
pub struct RegistrationRow {
    pub id: i32,
    pub sports_course: String,
    pub stu_num: String,
    pub student_name: String,
    pub coach_name: String,
    pub term: BigDecimal,
    pub add_drop_date: Option<String>,
}

#[derive(Debug, Clone, sqlx::FromRow, Serialize, Deserialize)]
pub struct PunchRow {
    pub local_id: i64,
    pub stu_num: Option<String>,
    pub student_name: Option<String>,
    pub punch_date: Option<String>,
    pub punch_time: Option<String>,
    pub weekday: Option<String>,
    pub pa: String,
}

#[derive(Debug, Clone, sqlx::FromRow, Serialize, Deserialize)]
pub struct ScheduleRow {
    pub id: i32,
    pub stu_num: String,
    pub coach_name: Option<String>,
    pub sports_course: Option<String>,
    pub student_name: Option<String>,
    pub term: Option<BigDecimal>,
    pub time_slot: Option<String>,
    pub schedule: Option<serde_json::Value>,
}

#[derive(Debug, Clone, sqlx::FromRow, Serialize, Deserialize)]
pub struct SessionRow {
    pub id: i32,
    pub sports_course: String,
    pub day: String,
    pub date: NaiveDate,
    pub time_slot: String,
    pub start_time: NaiveTime,
    pub end_time: NaiveTime,
    pub term: BigDecimal,
}

#[derive(Debug, Clone, sqlx::FromRow, Serialize, Deserialize)]
pub struct OverrideRow {
    pub sports_course: String,
    pub term: BigDecimal,
    pub punchdate: String,
}

/// Represents a loaded (external/offline) attendance record from Google Sheet.
/// These courses are conducted outside the university without biometric logs,
/// so the engine must predict dates using background intelligence.
#[derive(Debug, Clone, sqlx::FromRow, Serialize, Deserialize)]
pub struct LoadedAttendanceRow {
    pub id: i32,
    pub stu_num: String,
    pub student_name: Option<String>,
    pub sports_course: String,
    pub term: Option<BigDecimal>,
    pub coach_name: Option<String>,
    pub attended_count: i32,
    pub absent_count: i32,
    pub total_sessions: i32,
    pub attendance_percentage: Option<BigDecimal>,
    pub calculated_grade: Option<String>,
}

/// Represents an active grade override for a student in a course/term.
#[derive(Debug, Clone, sqlx::FromRow, Serialize, Deserialize)]
pub struct GradeOverrideRow {
    pub sports_course: String,
    pub term: BigDecimal,
    pub new_grade: String,
}

/// Represents an active special exemption granted by Sports Director / SuperAdmin.
#[derive(Debug, Clone, sqlx::FromRow, Serialize, Deserialize)]
pub struct SpecialExemptionRow {
    pub sports_course: String,
    pub term: BigDecimal,
    pub exemption_percentage: BigDecimal,
    pub new_grade: Option<String>,
}

/// Represents a MasterClass attendance boost (+10% or configured percentage).
#[derive(Debug, Clone, sqlx::FromRow, Serialize, Deserialize)]
pub struct MasterClassBoostRow {
    pub stu_num: String,
    pub boosted_sport_course: String,
    pub term: Option<BigDecimal>,
    pub boost_percentage: BigDecimal,
}

/// Represents a schedule class cancellation (individual student or all students in class).
#[derive(Debug, Clone, sqlx::FromRow, Serialize, Deserialize)]
pub struct ClassCancellationRow {
    pub cancellation_scope: String,
    pub sports_course: String,
    pub term: BigDecimal,
    pub cancellation_date: NaiveDate,
    pub punchdate: String,
    pub stu_num: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AttendanceRecord {
    pub stu_num: String,
    pub student_name: String,
    pub sports_course: String,
    pub coach_name: String,
    pub term: BigDecimal,
    pub punchdate: String,
    pub punchtime: Option<String>,
    pub weekday: String,
    pub attendance: String,
    pub grade: Option<String>,
}

#[derive(Debug)]
pub struct StudentDataBundle {
    pub stu_num: String,
    pub registrations: Vec<RegistrationRow>,
    pub punches: Vec<PunchRow>,
    pub unique_schedules: Vec<ScheduleRow>,
    pub course_sessions: Vec<SessionRow>,
    pub active_overrides: Vec<OverrideRow>,
    /// Loaded (external/offline) attendance — courses without biometric tracking
    pub loaded_attendances: Vec<LoadedAttendanceRow>,
    /// Active grade overrides (takes precedence over calculated grade)
    pub grade_overrides: Vec<GradeOverrideRow>,
    /// Active special exemptions (Sports Director percentage boost)
    pub special_exemptions: Vec<SpecialExemptionRow>,
    /// Verified / manually marked MasterClass attendance boosts
    pub masterclass_boosts: Vec<MasterClassBoostRow>,
    /// Active class cancellations (individual or class-wide)
    pub class_cancellations: Vec<ClassCancellationRow>,
}


