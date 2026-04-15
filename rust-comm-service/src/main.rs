// src/main.rs
// Entry point — wires up the actix-web server with all routes,
// middleware, DB pool, Redis pool, and startup tasks.

mod cache;
mod config;
mod db;
mod handlers;
mod models;

use actix_web::{
    dev::ServiceRequest, middleware, web, App, HttpServer,
    HttpResponse, Error,
};
use actix_web::web::Data;
use deadpool_redis::{Config as RedisConfig, Runtime};
use std::sync::Arc;
use handlers::{
    AppState,
    email_config, message_type, send_email, history,
};

// ─── Auth middleware factory ──────────────────────────────────────────────────
// Validates X-Internal-Key on every request so only Node.js can call Rust.
async fn check_internal_key(
    req:  ServiceRequest,
    next: actix_web::middleware::Next<actix_web::body::BoxBody>,
) -> Result<actix_web::dev::ServiceResponse<actix_web::body::BoxBody>, Error> {
    // Allow health check without key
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

    if key != expected || key.is_empty() {
        let resp = HttpResponse::Unauthorized()
            .json(serde_json::json!({ "error": "Unauthorized — invalid internal key" }));
        return Ok(req.into_response(resp));
    }

    next.call(req).await
}

// ─── Startup: seed default message types if table is empty ───────────────────
async fn seed_message_types(db: &sqlx::PgPool) -> anyhow::Result<()> {
    let count: i64 = sqlx::query_scalar!(
        "SELECT COUNT(*) FROM app.communication_message_types"
    )
    .fetch_one(db)
    .await?
    .unwrap_or(0);

    if count > 0 {
        tracing::info!("Message types already seeded ({count}) — skipping");
        return Ok(());
    }

    let types = vec![
        ("AW", "Academic Warning",  1,
         "Academic Warning Notice — {{student_name}} (Batch {{batch}})",
         include_str!("../templates/aw.txt")),
        ("AP", "Academic Probation", 2,
         "Academic Probation Notice — {{student_name}} (Batch {{batch}})",
         include_str!("../templates/ap.txt")),
        ("LOA", "Leave of Absence",  3,
         "Leave of Absence Communication — {{student_name}} (Batch {{batch}})",
         include_str!("../templates/loa.txt")),
    ];

    for (code, label, order, subject, body) in types {
        sqlx::query!(
            r#"INSERT INTO app.communication_message_types
                 (id, code, label, default_subject, default_body, is_active, sort_order, created_at, updated_at)
               VALUES (gen_random_uuid(), $1, $2, $3, $4, true, $5, NOW(), NOW())
               ON CONFLICT (code) DO NOTHING"#,
            code, label, subject, body, order
        )
        .execute(db)
        .await?;
        tracing::info!(code, "Seeded message type");
    }

    Ok(())
}

#[actix_web::main]
async fn main() -> anyhow::Result<()> {
    // ── Logging ───────────────────────────────────────────────────────────────
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::from_default_env()
                .add_directive("rust_comm_service=info".parse()?)
                .add_directive("actix_web=warn".parse()?),
        )
        .init();

    // ── Config ────────────────────────────────────────────────────────────────
    let config = Arc::new(config::Config::from_env()?);
    tracing::info!(port = config.port, "Starting rust-comm-service");

    // ── Database pool ─────────────────────────────────────────────────────────
    let db = db::create_pool(&config.database_url, config.db_pool_max).await?;

    // ── Redis pool ────────────────────────────────────────────────────────────
    let redis_cfg = RedisConfig::from_url(&config.redis_url);
    let redis = redis_cfg.create_pool(Some(Runtime::Tokio1))?;
    tracing::info!(url = %config.redis_url, "Redis pool ready");

    // ── Startup tasks ─────────────────────────────────────────────────────────
    seed_message_types(&db).await?;

    // ── Build shared state ────────────────────────────────────────────────────
    let state = web::Data::new(AppState {
        db,
        redis,
        config: config.clone(),
    });

    let bind_addr = format!("127.0.0.1:{}", config.port); // internal only
    tracing::info!("Listening on {bind_addr} (internal)");

    // ── HTTP Server ───────────────────────────────────────────────────────────
    HttpServer::new(move || {
        App::new()
            .app_data(state.clone())
            .app_data(web::JsonConfig::default().error_handler(|err, _| {
                let resp = HttpResponse::BadRequest()
                    .json(serde_json::json!({ "error": err.to_string() }));
                actix_web::error::InternalError::from_response(err, resp).into()
            }))
            .wrap(middleware::Logger::default())
            .wrap(middleware::Compress::default())
            // ── Health (no auth needed) ───────────────────────────────────
            .route("/health", web::get().to(|| async {
                HttpResponse::Ok().json(serde_json::json!({ "status": "ok" }))
            }))
            // ── All other routes require X-Internal-Key ───────────────────
            .service(
                web::scope("/api/comm")
                    .wrap(middleware::from_fn(check_internal_key))
                    // Message types
                    .route("/message-types",                   web::get().to(message_type::list))
                    // Email configs
                    .route("/email-configs",                   web::get().to(email_config::list))
                    .route("/email-configs",                   web::post().to(email_config::create))
                    .route("/email-configs/{id}",              web::put().to(email_config::update))
                    .route("/email-configs/{id}/set-default",  web::put().to(email_config::set_default))
                    .route("/email-configs/{id}",              web::delete().to(email_config::delete))
                    .route("/email-configs/{id}/test",         web::post().to(email_config::test))
                    // Send email
                    .route("/send",                            web::post().to(send_email::send))
                    // Student history
                    .route("/history/{student_id}",            web::get().to(history::get_student_history)),
            )
    })
    .bind(bind_addr)?
    .workers(num_cpus::get())   // one actix worker per CPU core
    .run()
    .await?;

    Ok(())
}
