use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StudentProfile {
    pub student_id: String,
    pub name: Option<String>,
    pub email: Option<String>,
    pub batch: String,
    pub current_year: Option<i32>,
    pub cgpa: Option<f64>,
    pub major: Option<String>,
    pub secondary_major: Option<String>,
    pub minor: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AuditCourse {
    pub course_code: String,
    pub course_title: Option<String>,
    pub term_name: Option<String>,
    pub credits: f64,
    pub grade: Option<String>,
    pub requirement: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RequirementCredits {
    pub short_name: String,
    pub earned: f64,
    pub enrolled: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CreditsSummary {
    pub total_earned: f64,
    pub total_enrolled: f64,
    pub total_required: Option<f64>,
    pub by_requirement: Vec<RequirementCredits>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub generated_at: String,
    pub student: StudentProfile,
    pub credits: CreditsSummary,
    pub completed: Vec<AuditCourse>,
    pub enrolled: Vec<AuditCourse>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PlanCourse {
    pub course_code: String,
    pub course_title: Option<String>,
    pub credits: f64,
    pub semester: Option<String>,
    pub attribute: Option<String>,
    pub short_name: Option<String>,
    pub status: String, // COMPLETED | ENROLLED | PENDING
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PlanYear {
    pub year: Option<i32>, // None = annexure row without a usable year
    pub label: String,     // "Year 2" or "Year not specified"
    pub is_catch_up: bool, // year < current_year
    pub is_current: bool,  // year == current_year
    pub core: Vec<PlanCourse>,
    pub electives: Vec<PlanCourse>,
    pub core_credits: f64,
    pub elective_credits: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PlanTotals {
    pub core_credits: f64,
    pub elective_credits: f64,
    pub core_credits_completed: f64,
    pub core_credits_enrolled: f64,
    pub core_credits_remaining: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProgramPlan {
    pub name: String,
    pub kind: String, // MAJOR | MINOR
    pub totals: PlanTotals,
    pub years: Vec<PlanYear>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Proposal {
    pub major: Option<ProgramPlan>,
    pub minor: Option<ProgramPlan>,
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct AnnexureRow {
    pub course_code: String,
    pub course_title: Option<String>,
    pub credits: f64,
    pub semester: Option<String>,
    pub year_no: Option<i32>,
    pub attribute: Option<String>,
    pub short_name: Option<String>,
}
