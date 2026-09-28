// rust-sports-attendance-service/src/main.rs
mod api;
mod attendance;
mod checkpoint;
mod config;
mod db;
mod lock;
mod redis_pool;
mod scheduler;

use actix_web::{middleware, web, App, HttpServer};
use std::sync::Arc;

use api::{configure_routes, AppState};
use config::Config;
use scheduler::{start_scheduler, GenerationStatus};

#[actix_web::main]
async fn main() -> anyhow::Result<()> {
    // ── Logging ───────────────────────────────────────────────────────────────
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::from_default_env()
                .add_directive("rust_sports_attendance_service=info".parse()?)
                .add_directive("actix_web=warn".parse()?),
        )
        .init();

    tracing::info!("Starting rust-sports-attendance-service...");

    // ── Configuration ─────────────────────────────────────────────────────────
    let config = Arc::new(Config::from_env()?);
    tracing::info!(
        port = config.port,
        max_concurrent_students = config.max_concurrent_students,
        db_pool_max = config.db_pool_max,
        schedule_interval_secs = config.schedule_interval_secs,
        "Configuration loaded successfully"
    );

    // ── Database Connection Pool ──────────────────────────────────────────────
    let pool = db::create_pool(&config.database_url, config.db_pool_max).await?;

    // ── Redis Connection Pool ─────────────────────────────────────────────────
    let redis_pool = redis_pool::create_redis_pool(&config.redis_url)?;

    // ── Shared Generation Status ──────────────────────────────────────────────
    let status = Arc::new(GenerationStatus::default());

    // ── Start Background Attendance Scheduler ─────────────────────────────────
    start_scheduler(
        pool.clone(),
        redis_pool.clone(),
        config.clone(),
        status.clone(),
    );

    // ── HTTP API Server ───────────────────────────────────────────────────────
    let app_state = AppState {
        pool,
        redis_pool,
        config: config.clone(),
        status,
    };

    let bind_addr = format!("127.0.0.1:{}", config.port);
    tracing::info!("HTTP server listening on http://{} (internal only)", bind_addr);

    HttpServer::new(move || {
        App::new()
            .app_data(web::Data::new(app_state.clone()))
            .wrap(middleware::Logger::default())
            .wrap(middleware::Compress::default())
            .configure(configure_routes)
    })
    .bind(&bind_addr)?
    .run()
    .await?;

    Ok(())
}
