// rust-planning-service/src/dto.rs
// Request and response data transfer objects for all endpoints.

use serde::{Deserialize, Serialize};
use crate::engine::sectioning::Strategy;
use crate::engine::split::{SplitPlan, SplitStats};

// ── Pure Sectioning Plan DTOs (/v1/sectioning/plan) ──────────────────────────

#[derive(Debug, Deserialize)]
pub struct PlanReq {
    pub items: Vec<PlanReqItem>,
}

#[derive(Debug, Deserialize)]
pub struct PlanReqItem {
    pub key: String,
    pub enrolled: u32,
    pub cap: u32,
    #[serde(default = "default_ratio_pct")]
    pub ratio_pct: u32,
    #[serde(default)]
    pub strategy: Strategy,
    #[serde(default)]
    pub plan: Option<SplitPlan>,
}

fn default_ratio_pct() -> u32 {
    75
}

#[derive(Debug, Serialize)]
pub struct PlanResp {
    pub items: Vec<PlanRespItem>,
}

#[derive(Debug, Serialize)]
pub struct PlanRespItem {
    pub key: String,
    pub sizes: Vec<u32>,
    pub count: usize,
    pub stats: SplitStats,
}

// ── Sectioning Apply DTOs (/v1/sectioning/apply) ─────────────────────────────

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
pub enum ApplyMode {
    #[serde(rename = "FILL_MISSING")]
    FillMissing,
    #[serde(rename = "REGENERATE_UNLOCKED")]
    RegenerateUnlocked,
}

#[derive(Debug, Deserialize)]
pub struct ApplyReq {
    pub cycle_id: i32,
    pub mode: ApplyMode,
    pub offering_ids: Option<Vec<i32>>,
    pub batches: Option<Vec<String>>,
    pub dry_run: Option<bool>,
    pub user_id: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Skipped {
    pub offering_id: i32,
    pub course_code: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Warning {
    pub offering_id: i32,
    pub code: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OfferingPreview {
    pub offering_id: i32,
    pub batch: String,
    pub semester: String,
    pub course_code: String,
    pub demand: i32,
    pub capacity: u32,
    pub capacity_source: String,
    pub sizes: Vec<u32>,
    pub section_ids: Vec<Option<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ApplyResp {
    pub cycle_id: i32,
    pub dry_run: bool,
    pub offerings_processed: u32,
    pub sections_created: u32,
    pub sections_updated: u32,
    pub sections_cancelled: u32,
    pub sections_deleted: u32,
    pub skipped: Vec<Skipped>,
    pub warnings: Vec<Warning>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preview: Option<Vec<OfferingPreview>>,
}

// ── Cycle Validation DTOs (/v1/validate/cycle) ──────────────────────────────

#[derive(Debug, Deserialize)]
pub struct ValidateReq {
    pub cycle_id: i32,
    pub department_id: Option<i32>,
    pub rules: Option<Vec<String>>,
}

#[derive(Debug, Serialize)]
pub struct ValidationCounts {
    #[serde(rename = "ERROR")]
    pub error: usize,
    #[serde(rename = "WARN")]
    pub warn: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct Finding {
    pub rule: String,
    pub severity: String, // "ERROR" | "WARN"
    #[serde(skip_serializing_if = "Option::is_none")]
    pub offering_id: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub section_pk: Option<i32>,
    pub message: String,
    pub hint: String,
}

#[derive(Debug, Serialize)]
pub struct ValidateResp {
    pub counts: ValidationCounts,
    pub findings: Vec<Finding>,
    pub truncated: bool,
}
