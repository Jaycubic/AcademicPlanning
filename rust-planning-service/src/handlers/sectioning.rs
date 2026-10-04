// rust-planning-service/src/handlers/sectioning.rs
// Sectioning HTTP endpoints: pure calculation (/plan) and transactional apply (/apply).

use actix_web::{web, HttpResponse};

use crate::apply::apply_sectioning;
use crate::auth::AppState;
use crate::dto::{ApplyReq, PlanReq, PlanResp, PlanRespItem};
use crate::engine::sectioning::{plan_sizes, PlanInput};
use crate::errors::AppError;

pub async fn plan(req: web::Json<PlanReq>) -> Result<HttpResponse, AppError> {
    let mut items = Vec::with_capacity(req.items.len());
    for item in &req.items {
        let input = PlanInput {
            enrolled: item.enrolled,
            cap: item.cap,
            min_tail_hundredths: item.ratio_pct,
            strategy: item.strategy,
        };
        let sizes = plan_sizes(&input).map_err(AppError::BadRequest)?;
        let count = sizes.len();
        items.push(PlanRespItem {
            key: item.key.clone(),
            sizes,
            count,
        });
    }

    Ok(HttpResponse::Ok().json(PlanResp { items }))
}

pub async fn apply(
    state: web::Data<AppState>,
    req: web::Json<ApplyReq>,
) -> Result<HttpResponse, AppError> {
    let resp = apply_sectioning(&state.db, req.into_inner()).await?;
    Ok(HttpResponse::Ok().json(resp))
}
