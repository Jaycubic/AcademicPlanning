// rust-photo-service/src/main.rs
// Entry point — wires up actix-web with routes, middleware,
// MySQL pool, Redis pool for the Photo Upload Portal.
// Binds to 127.0.0.1:8086 (internal only — Node.js proxies public traffic).

mod cache;
mod config;
mod db;
mod handlers;
mod models;

use actix_web::{middleware, web, App, HttpServer, HttpResponse, Error};
use actix_web::dev::ServiceRequest;
use actix_web::web::Data;
use deadpool_redis::{Config as RedisConfig, Runtime};
use std::sync::Arc;
use handlers::AppState;

// ─── Auth middleware: X-Internal-Key ─────────────────────────────────────────
async fn check_internal_key(
    req:  ServiceRequest,
    next: middleware::Next<actix_web::body::BoxBody>,
) -> Result<actix_web::dev::ServiceResponse<actix_web::body::BoxBody>, Error> {
    // Health endpoint is always public
    if req.path() == "/health" {
        return next.call(req).await;
    }

    let key = req.headers()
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
                .add_directive("rust_photo_service=info".parse()?)
                .add_directive("actix_web=warn".parse()?),
        )
        .init();

    // ── Config ────────────────────────────────────────────────────────────────
    let config = Arc::new(config::Config::from_env()?);
    tracing::info!(port = config.port, photo_dir = %config.photo_dir, "Starting rust-photo-service");

    // Ensure photo directory exists (warn if fails, e.g. local dev)
    if let Err(e) = std::fs::create_dir_all(&config.photo_dir) {
        tracing::warn!(photo_dir = %config.photo_dir, "Could not create photo dir (using database as primary store): {}", e);
    }

    // ── MySQL pool ────────────────────────────────────────────────────────────
    let db = db::create_pool(&config.database_url, config.db_pool_max).await?;

    // ── Redis pool ────────────────────────────────────────────────────────────
    let redis_cfg = RedisConfig::from_url(&config.redis_url);
    let redis = redis_cfg.create_pool(Some(Runtime::Tokio1))?;
    tracing::info!(url = %config.redis_url, "Redis pool ready");

    // ── Shared state ──────────────────────────────────────────────────────────
    let state = web::Data::new(AppState {
        db,
        redis,
        config: config.clone(),
    });

    let bind_addr = format!("127.0.0.1:{}", config.port);
    tracing::info!("Listening on {bind_addr} (internal only)");

    // ── HTTP Server ───────────────────────────────────────────────────────────
    HttpServer::new(move || {
        App::new()
            .app_data(state.clone())
            // Allow up to 10MB payload (Rust validates actual photo size separately)
            .app_data(web::PayloadConfig::new(10 * 1024 * 1024))
            .app_data(web::JsonConfig::default().error_handler(|err, _| {
                let resp = HttpResponse::BadRequest()
                    .json(serde_json::json!({ "error": err.to_string() }));
                actix_web::error::InternalError::from_response(err, resp).into()
            }))
            .wrap(middleware::Logger::default())
            .wrap(middleware::Compress::default())
            // Health — no auth
            .route("/health", web::get().to(|| async {
                HttpResponse::Ok().json(serde_json::json!({
                    "status": "ok",
                    "service": "rust-photo-service",
                }))
            }))
            // All /api/photo/* require X-Internal-Key
            .service(
                web::scope("/api/photo")
                    .wrap(middleware::from_fn(check_internal_key))
                    .route("/validate", web::post().to(handlers::validate::validate))
                    .route("/upload",   web::post().to(handlers::upload::upload))
                    .route("/logout",   web::post().to(handlers::validate::logout))
                    .route("/download", web::get().to(handlers::upload::download))
            )
    })
    .bind(bind_addr)?
    .workers(num_cpus::get() * 2) // Double workers for I/O-bound upload work
    .run()
    .await?;

    Ok(())
}
