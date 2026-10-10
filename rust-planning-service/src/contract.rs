// rust-planning-service/src/contract.rs
// Stateless contract DTOs for /v1/sectioning/plan endpoint.
// Rust receives explicit inputs, computes section sizes and IDs, and returns JSON.
// No database access is required for this contract.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Deserialize)]
pub struct SectioningPlanRequest {
    #[serde(default = "default_version")]
    pub version: String,
    #[serde(default)]
    pub defaults: SectioningDefaults,
    #[serde(default)]
    pub letter_sets: Vec<LetterSet>,
    #[serde(default)]
    pub offerings: Vec<SectioningOfferingInput>,
}

fn default_version() -> String {
    "1.0".to_string()
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct SectioningDefaults {
    #[serde(default = "default_strategy")]
    pub strategy: SectioningStrategy,
    #[serde(default = "default_min_tail_ratio")]
    pub min_tail_ratio: f64,
}

fn default_strategy() -> SectioningStrategy {
    SectioningStrategy::FillThenRebalance
}

fn default_min_tail_ratio() -> f64 {
    0.75
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize, Default)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SectioningStrategy {
    #[default]
    FillThenRebalance,
    Even,
}

#[derive(Debug, Clone, Deserialize)]
pub struct LetterSet {
    pub code: String,
    pub letters: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SectioningOfferingInput {
    pub key: String,
    pub batch: String,
    pub semester: String,
    pub course_code: String,
    pub demand_count: i32,
    pub capacity: i32,
    pub section_prefix: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct SectioningPlanResponse {
    pub version: String,
    pub offerings: Vec<SectioningOfferingOutput>,
    pub warnings: Vec<PlannerWarning>,
}

#[derive(Debug, Clone, Serialize)]
pub struct SectioningOfferingOutput {
    pub key: String,
    pub sections: Vec<SectionPlanOutput>,
}

#[derive(Debug, Clone, Serialize)]
pub struct SectionPlanOutput {
    pub seq: i32,
    pub section_id: String,
    pub section_letters: String,
    pub capacity: i32,
    pub enrolled: i32,
}

#[derive(Debug, Clone, Serialize)]
pub struct PlannerWarning {
    pub code: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<serde_json::Value>,
}
