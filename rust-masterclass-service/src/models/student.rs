// rust-masterclass-service/src/models/student.rs

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EligibleCourse {
    pub sports_course: String,
    pub attendance_pct: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AlreadyRegisteredEvent {
    pub event_uid: String,
    pub boosted_sport_course: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StudentLookupResponse {
    pub stu_num: String,
    pub student_name: String,
    pub batch: String,
    pub eligible_courses: Vec<EligibleCourse>,
    pub open_events: Vec<super::event::OpenEvent>,
    pub already_registered: Vec<AlreadyRegisteredEvent>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub suggested_default_course: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct StudentLookupRequest {
    pub stu_num: String,
}
