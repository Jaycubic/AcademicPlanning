// rust-sports-attendance-service/src/redis_pool.rs
use deadpool_redis::{Config as RedisConfig, Pool as RedisPool, Runtime};

pub fn create_redis_pool(redis_url: &str) -> anyhow::Result<RedisPool> {
    let cfg = RedisConfig::from_url(redis_url);
    let pool = cfg.create_pool(Some(Runtime::Tokio1))?;
    tracing::info!("Redis connection pool established");
    Ok(pool)
}
