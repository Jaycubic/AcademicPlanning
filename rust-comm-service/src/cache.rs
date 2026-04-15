// src/cache.rs
// Redis caching layer — mirrors the pattern from cacheAnnexure.js but fully async.
//
// Pattern:
//   cache::get_or_set(&pool, key, ttl_secs, || async { ... }).await
//
// Keys used by this service:
//   comm:message_types           → Vec<MessageType>         TTL: 1h
//   comm:email_configs           → Vec<EmailConfigPublic>   TTL: 5m
//   comm:history:{student_id}    → StudentHistory           TTL: 10m

use deadpool_redis::Pool as RedisPool;
use redis::AsyncCommands;
use serde::{de::DeserializeOwned, Serialize};
use std::future::Future;

/// Fetch `key` from Redis as JSON.  On miss, calls `loader()`, stores the
/// result, and returns it. TTL is in seconds.
pub async fn get_or_set<T, Fut, F>(
    pool: &RedisPool,
    key: &str,
    ttl_secs: u64,
    loader: F,
) -> anyhow::Result<T>
where
    T: Serialize + DeserializeOwned,
    F: FnOnce() -> Fut,
    Fut: Future<Output = anyhow::Result<T>>,
{
    let mut conn = pool.get().await?;

    // Try cache first
    let cached: Option<String> = conn.get(key).await.unwrap_or(None);
    if let Some(json) = cached {
        if let Ok(val) = serde_json::from_str::<T>(&json) {
            tracing::debug!(key, "Cache HIT");
            return Ok(val);
        }
    }

    // Cache miss — run the loader
    tracing::debug!(key, "Cache MISS — loading from DB");
    let value = loader().await?;
    let json = serde_json::to_string(&value)?;
    let _: () = conn.set_ex(key, json, ttl_secs).await?;

    Ok(value)
}

/// Invalidate one or more cache keys.
pub async fn invalidate(pool: &RedisPool, keys: &[&str]) -> anyhow::Result<()> {
    let mut conn = pool.get().await?;
    for key in keys {
        tracing::debug!(key, "Cache INVALIDATE");
        let _: () = conn.del(*key).await.unwrap_or(());
    }
    Ok(())
}

/// Invalidate all keys matching a prefix (uses SCAN — safe on large Redis).
pub async fn invalidate_prefix(pool: &RedisPool, prefix: &str) -> anyhow::Result<()> {
    let mut conn = pool.get().await?;
    let mut cursor: u64 = 0;
    let pattern = format!("{}*", prefix);
    loop {
        let (next_cursor, keys): (u64, Vec<String>) = redis::cmd("SCAN")
            .arg(cursor)
            .arg("MATCH")
            .arg(&pattern)
            .arg("COUNT")
            .arg(100u64)
            .query_async(&mut *conn)
            .await?;
        for key in &keys {
            let _: () = conn.del(key.as_str()).await.unwrap_or(());
        }
        cursor = next_cursor;
        if cursor == 0 {
            break;
        }
    }
    Ok(())
}

/// Store a raw JSON string under a key with a TTL.
pub async fn set_raw(pool: &RedisPool, key: &str, json: &str, ttl_secs: u64) -> anyhow::Result<()> {
    let mut conn = pool.get().await?;
    let _: () = conn.set_ex(key, json, ttl_secs).await?;
    Ok(())
}
