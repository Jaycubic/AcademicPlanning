// rust-planning-service/src/handlers/sectioning.rs
// Sectioning HTTP endpoints: pure calculation (/plan) and transactional apply (/apply).

use actix_web::{web, HttpResponse};

use crate::apply::apply_sectioning;
use crate::auth::AppState;
use crate::dto::{ApplyReq, PlanReq, PlanResp, PlanRespItem};
use crate::engine::sectioning::{plan_sizes, PlanInput};
use crate::engine::split::{compute_stats, sizes_for, SplitError};
use crate::errors::AppError;

pub async fn plan(req: web::Json<PlanReq>) -> Result<HttpResponse, AppError> {
    let mut items = Vec::with_capacity(req.items.len());
    for item in &req.items {
        let (sizes, headroom) = if let Some(ref sp) = item.plan {
            let s = sizes_for(sp, item.enrolled, item.ratio_pct).map_err(|e| match e {
                SplitError::Stale => AppError::BadRequest("CUSTOM split sum does not match enrolled".into()),
                SplitError::Invalid(msg) => AppError::BadRequest(msg),
            })?;
            let hr = sp.headroom();
            (s, hr)
        } else {
            let input = PlanInput {
                enrolled: item.enrolled,
                cap: item.cap,
                min_tail_hundredths: item.ratio_pct,
                strategy: item.strategy,
            };
            let s = plan_sizes(&input).map_err(AppError::BadRequest)?;
            (s, 0)
        };
        let count = sizes.len();
        let stats = compute_stats(&sizes, headroom);
        items.push(PlanRespItem {
            key: item.key.clone(),
            sizes,
            count,
            stats,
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
