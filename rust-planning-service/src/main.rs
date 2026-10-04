// rust-planning-service/src/main.rs
// Entry point — wires up actix-web with routes, middleware,
// and PostgreSQL pool for Academic Planning sectioning and cycle validation.
// Binds to 127.0.0.1:8088 (internal only — Node.js proxies all traffic).

use actix_web::middleware::from_fn;
use actix_web::web::Data;
use actix_web::{middleware, web, App, HttpResponse, HttpServer};
use std::sync::Arc;

use rust_planning_service::auth::{check_internal_key, AppState};
use rust_planning_service::config::Config;
use rust_planning_service::db;
use rust_planning_service::handlers;

#[actix_web::main]
async fn main() -> anyhow::Result<()> {
    // ── Config ────────────────────────────────────────────────────────────────
    let config = Arc::new(Config::from_env()?);

    // ── Logging ───────────────────────────────────────────────────────────────
    let env_filter = tracing_subscriber::EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new(&config.rust_log));

    tracing_subscriber::fmt().with_env_filter(env_filter).init();

    tracing::info!(port = config.port, "Starting rust-planning-service");

    // ── PostgreSQL Pool ───────────────────────────────────────────────────────
    let db = db::create_pool(&config.database_url, config.db_pool_max).await?;

    // ── Shared State ──────────────────────────────────────────────────────────
    let state = Data::new(AppState {
        db,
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
                        let resp = HttpResponse::BadRequest().json(serde_json::json!({
                            "error": err.to_string(),
                            "code": "BAD_REQUEST",
                        }));
                        actix_web::error::InternalError::from_response(err, resp).into()
                    }),
            )
            .wrap(middleware::Logger::default())
            .wrap(middleware::Compress::default())
            .wrap(from_fn(check_internal_key))
            // Public health endpoint
            .route("/health", web::get().to(handlers::health::health_check))
            // Authenticated v1 API endpoints
            .service(
                web::scope("/v1")
                    .service(
                        web::scope("/sectioning")
                            .route("/plan", web::post().to(handlers::sectioning::plan))
                            .route("/apply", web::post().to(handlers::sectioning::apply)),
                    )
                    .service(
                        web::scope("/validate")
                            .route("/cycle", web::post().to(handlers::validate::validate)),
                    ),
            )
    })
    .bind(&bind_addr)?
    .run()
    .await?;

    Ok(())
}
