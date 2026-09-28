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

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct CourseTermPair {
    pub sports_course: String,
    pub term_str: String,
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
}

#[derive(Debug)]
pub struct StudentDataBundle {
    pub stu_num: String,
    pub registrations: Vec<RegistrationRow>,
    pub punches: Vec<PunchRow>,
    pub unique_schedules: Vec<ScheduleRow>,
    pub course_sessions: Vec<SessionRow>,
    pub active_overrides: Vec<OverrideRow>,
}
