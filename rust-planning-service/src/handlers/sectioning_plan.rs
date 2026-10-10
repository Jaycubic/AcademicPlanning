// rust-planning-service/src/handlers/sectioning_plan.rs
// Stateless sectioning plan handler.
// Receives SectioningPlanRequest, computes section sizes and IDs, returns SectioningPlanResponse.
// No database access or background tasks.

use actix_web::{web, HttpResponse};
use crate::contract::SectioningPlanRequest;
use crate::engine::plan::compute_plan;
use crate::errors::PlanningEngineError;

pub async fn plan(payload: web::Json<SectioningPlanRequest>) -> Result<HttpResponse, PlanningEngineError> {
    let start = std::time::Instant::now();
    tracing::info!(
        offerings_count = payload.offerings.len(),
        version = %payload.version,
        "Received /v1/sectioning/plan calculation request"
    );
    let response = compute_plan(&payload)?;
    tracing::info!(
        offerings_count = response.offerings.len(),
        warnings_count = response.warnings.len(),
        elapsed_ms = start.elapsed().as_millis(),
        "Computed sectioning plan successfully"
    );
    Ok(HttpResponse::Ok().json(response))
}
