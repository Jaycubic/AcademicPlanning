// rust-planning-service/src/handlers/validate.rs
// Cycle validation endpoint handler.

use actix_web::{web, HttpResponse};

use crate::auth::AppState;
use crate::dto::ValidateReq;
use crate::errors::AppError;
use crate::validate::validate_cycle;

pub async fn validate(
    state: web::Data<AppState>,
    req: web::Json<ValidateReq>,
) -> Result<HttpResponse, AppError> {
    let resp = validate_cycle(&state.db, req.into_inner()).await?;
    Ok(HttpResponse::Ok().json(resp))
}
