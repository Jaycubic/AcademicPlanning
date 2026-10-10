// rust-planning-service/src/handlers/sectioning_plan.rs
// Stateless sectioning plan handler.
// Receives SectioningPlanRequest, computes section sizes and IDs, returns SectioningPlanResponse.
// No database access or background tasks.

use actix_web::{web, HttpResponse};
use crate::contract::SectioningPlanRequest;
use crate::engine::plan::compute_plan;
use crate::errors::PlanningEngineError;

pub async fn plan(payload: web::Json<SectioningPlanRequest>) -> Result<HttpResponse, PlanningEngineError> {
    let response = compute_plan(&payload)?;
    Ok(HttpResponse::Ok().json(response))
}
