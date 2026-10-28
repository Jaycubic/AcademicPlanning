mod auth;
mod config;
mod db;
mod domain;
mod errors;
mod middleware;
mod routes;
mod state;
mod worker;

use actix_web::{middleware::Logger, web, App, HttpServer};
use std::{net::SocketAddr, path::Path, sync::Arc, time::Duration};
use tracing_subscriber::EnvFilter;

use crate::{config::Config, state::AppState};

#[actix_web::main]
async fn main() -> anyhow::Result<()> {
    load_environment()?;
    let config = Arc::new(Config::from_env()?);
    tracing_subscriber::fmt()
        .json()
        .with_env_filter(
            EnvFilter::try_new(&config.rust_log)
                .unwrap_or_else(|_| EnvFilter::new("rust_electives_service=info,actix_web=info")),
        )
        .init();

    let postgres = db::create_postgres_pool(&config).await?;
    let mysql = db::create_identity_pool(&config).await?;
    db::validate_identity_schema(&mysql).await?;
    let state = web::Data::new(AppState {
        postgres,
        mysql,
        config: Arc::clone(&config),
    });

    worker::start_outbox_worker(state.clone());

    let bind_addr: SocketAddr = format!("{}:{}", config.bind_addr, config.port).parse()?;
    tracing::info!(%bind_addr, "Starting electives service");
    let app_config = Arc::clone(&config);

    HttpServer::new(move || {
        App::new()
            .app_data(state.clone())
            .app_data(web::JsonConfig::default().limit(app_config.max_request_bytes))
            .wrap(Logger::default())
            .wrap(middleware::InternalServiceAuth::new(
                app_config.internal_key.clone(),
            ))
            .configure(routes::configure)
    })
    .workers(config.http_workers)
    .keep_alive(Duration::from_secs(30))
    .client_request_timeout(Duration::from_secs(config.request_timeout_secs))
    .bind(bind_addr)?
    .run()
    .await?;

    Ok(())
}

fn load_environment() -> anyhow::Result<()> {
    let service_env = Path::new(".env");
    if service_env.is_file() {
        if let Ok(content) = std::fs::read_to_string(service_env) {
            for raw_line in content.lines() {
                let line = raw_line.trim();
                if line.is_empty() || line.starts_with('#') {
                    continue;
                }
                if let Some((key, val)) = line.split_once('=') {
                    let key = key.trim();
                    let mut val = val.trim();
                    if (val.starts_with('"') && val.ends_with('"') && val.len() >= 2)
                        || (val.starts_with('\'') && val.ends_with('\'') && val.len() >= 2)
                    {
                        val = &val[1..val.len() - 1];
                    }
                    if !key.is_empty() {
                        std::env::set_var(key, val);
                    }
                }
            }
        }
    }
    Ok(())
}
