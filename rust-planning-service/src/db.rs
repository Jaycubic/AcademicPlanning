// rust-planning-service/src/db.rs
// Creates and returns the async PostgreSQL connection pool.
// sqlx PgPool is Send + Sync + Clone — safe to share across actix workers.

use sqlx::postgres::PgPoolOptions;
use sqlx::PgPool;

pub async fn create_pool(database_url: &str, max_connections: u32) -> anyhow::Result<PgPool> {
    let pool = PgPoolOptions::new()
        .max_connections(max_connections)
        .connect(database_url)
        .await?;

    tracing::info!(
        max_connections,
        "PostgreSQL connection pool established for rust-planning-service"
    );
    Ok(pool)
}
