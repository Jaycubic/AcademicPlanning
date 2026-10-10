// rust-planning-service/src/main.rs
// Entry point — wires up actix-web with routes for stateless sectioning.
// Binds to 127.0.0.1:8078 (internal only — Node.js proxies all traffic).
// This service is now stateless and does not require PostgreSQL.

use actix_web::web::Data;
use actix_web::{middleware, web, App, HttpServer};
use std::sync::Arc;

use rust_planning_service::auth::{check_internal_key, AppState};
use rust_planning_service::config::Config;
use rust_planning_service::handlers;

#[actix_web::main]
async fn main() -> anyhow::Result<()> {
    // ── Config ────────────────────────────────────────────────────────────────
    let config = Arc::new(Config::from_env()?);

    // ── Logging ───────────────────────────────────────────────────────────────
    let env_filter = tracing_subscriber::EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new(&config.rust_log));

    tracing_subscriber::fmt().with_env_filter(env_filter).init();

    tracing::info!(port = config.port, "Starting rust-planning-service (stateless mode)");

    // ── Shared State (no database pool) ──────────────────────────────────────
    let state = Data::new(AppState {
        config: config.clone(),
    });

    let bind_addr = format!("127.0.0.1:{}", config.port);
    tracing::info!("Listening on {bind_addr} (internal only)");

    // ── HTTP Server ───────────────────────────────────────────────────────────
    HttpServer::new(move || {
        App::new()
            .app_data(state.clone())
            .app_data(
                web::JsonConfig::default()
                    .limit(8 * 1024 * 1024)
                    .error_handler(|err, _| {
                        let resp = actix_web::HttpResponse::BadRequest().json(
                            serde_json::json!({
                                "error": err.to_string(),
                                "code": "BAD_REQUEST",
                            }),
                        );
                        actix_web::error::InternalError::from_response(err, resp).into()
                    }),
            )
            .wrap(middleware::Logger::default())
            .wrap(middleware::Compress::default())
            // Health — public, no auth, no database
            .route("/health", web::get().to(handlers::health::health_check))
            // All /v1/* require X-Internal-Key
            .service({
                let v1 = web::scope("/v1")
                    .wrap(middleware::from_fn(check_internal_key))
                    .service(
                        web::scope("/sectioning")
                            // New stateless /plan endpoint (preferred for generation)
                            .route("/plan", web::post().to(handlers::sectioning_plan::plan)),
                    );

                #[cfg(feature = "database")]
                let v1 = v1.service(
                    web::scope("/validate")
                        .route("/cycle", web::post().to(handlers::validate::validate)),
                );

                v1
            })
    })
    .bind(&bind_addr)?
    .run()
    .await?;

    Ok(())
}
