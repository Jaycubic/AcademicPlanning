// rust-masterclass-service/src/main.rs
// Entry point — wires up actix-web with routes, middleware,
// and PostgreSQL pool for the Sports MasterClass Registration Portal.
// Binds to 127.0.0.1:8087 (internal only — Node.js proxies public traffic).

mod cache;
mod config;
mod db;
mod handlers;
mod models;
mod ocr;
mod quality;
mod utr_classifier;

use actix_web::dev::ServiceRequest;
use actix_web::web::Data;
use actix_web::{middleware, web, App, Error, HttpResponse, HttpServer};
use handlers::{AppState, OCR_CONCURRENCY};
use std::sync::Arc;
use tokio::sync::Semaphore;

// ─── Auth middleware: X-Internal-Key ─────────────────────────────────────────
async fn check_internal_key(
    req: ServiceRequest,
    next: middleware::Next<actix_web::body::BoxBody>,
) -> Result<actix_web::dev::ServiceResponse<actix_web::body::BoxBody>, Error> {
    // Health endpoint is always public
    if req.path() == "/health" {
        return next.call(req).await;
    }

    let key = req
        .headers()
        .get("x-internal-key")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");

    let expected = req
        .app_data::<Data<AppState>>()
        .map(|s| s.config.internal_api_key.as_str())
        .unwrap_or("");

    if key.is_empty() || key != expected {
        let resp = HttpResponse::Unauthorized()
            .json(serde_json::json!({ "error": "Unauthorized — invalid internal key" }));
        return Ok(req.into_response(resp));
    }
    next.call(req).await
}

#[actix_web::main]
async fn main() -> anyhow::Result<()> {
    // ── Logging ───────────────────────────────────────────────────────────────
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::from_default_env()
                .add_directive("rust_masterclass_service=info".parse()?)
                .add_directive("actix_web=warn".parse()?),
        )
        .init();

    // ── Config ────────────────────────────────────────────────────────────────
    let config = Arc::new(config::Config::from_env()?);
    let quality_config = quality::QualityConfig::from_app_config(&config);
    tracing::info!(port = config.port, "Starting rust-masterclass-service");

    // ── PostgreSQL Pool ───────────────────────────────────────────────────────
    let db = db::create_pool(&config.database_url, config.db_pool_max).await?;

    // ── Shared State ──────────────────────────────────────────────────────────
    let state = web::Data::new(AppState {
        db,
        config: config.clone(),
        quality_config,
        ocr_semaphore: Arc::new(Semaphore::new(OCR_CONCURRENCY)),
    });

    let bind_addr = format!("127.0.0.1:{}", config.port);
    tracing::info!("Listening on {bind_addr} (internal only)");

    // ── HTTP Server ───────────────────────────────────────────────────────────
    HttpServer::new(move || {
        App::new()
            .app_data(state.clone())
            .app_data(web::PayloadConfig::new(2 * 1024 * 1024))
            .app_data(web::JsonConfig::default().error_handler(|err, _| {
                let resp = HttpResponse::BadRequest()
                    .json(serde_json::json!({ "error": err.to_string() }));
                actix_web::error::InternalError::from_response(err, resp).into()
            }))
            .wrap(middleware::Logger::default())
            .wrap(middleware::Compress::default())
            // Health — no auth
            .route(
                "/health",
                web::get().to(|| async {
                    HttpResponse::Ok().json(serde_json::json!({
                        "status": "ok",
                        "service": "rust-masterclass-service",
                    }))
                }),
            )
            // All /api/masterclass/* require X-Internal-Key
            .service(
                web::scope("/api/masterclass")
                    .wrap(middleware::from_fn(check_internal_key))
                    .app_data(web::PayloadConfig::new(8 * 1024 * 1024))
                    .route("/status", web::get().to(handlers::status::get_status))
                    .route("/lookup", web::post().to(handlers::lookup::lookup_student))
                    .route("/active-qr", web::get().to(handlers::qr::get_active_qr))
                    .route("/register", web::post().to(handlers::register::register_student))
                    .route(
                        "/upload-screenshot",
                        web::post()
                            .to(handlers::upload_screenshot::upload_screenshot),
                    ),
            )
    })
    .bind(bind_addr)?
    .workers(num_cpus::get())
    .run()
    .await?;

    Ok(())
}
