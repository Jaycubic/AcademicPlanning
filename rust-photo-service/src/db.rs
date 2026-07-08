// src/db.rs
// Creates and returns the async MySQL connection pool.
// sqlx MySqlPool is Send + Sync + Clone — safe to share across actix workers.

use sqlx::mysql::MySqlPoolOptions;
use sqlx::MySqlPool;

pub async fn create_pool(database_url: &str, max_connections: u32) -> anyhow::Result<MySqlPool> {
    let pool = MySqlPoolOptions::new()
        .max_connections(max_connections)
        .connect(database_url)
        .await?;

    tracing::info!(
        max_connections,
        "MySQL connection pool established"
    );
    Ok(pool)
}
