// src/cache.rs
// Async Redis caching — mirrors the cacheAnnexure.js pattern.
//
// Uses explicit redis::cmd() builder everywhere instead of AsyncCommands
// trait methods, which avoids type-inference and deref issues across
// different deadpool-redis / redis-rs minor versions.
//
// Keys used by this service:
//   comm:message_types        → Vec<MessageType>          TTL: 1h (config)
//   comm:email_configs        → Vec<EmailConfigPublic>    TTL: 5m
//   comm:history:{student_id} → StudentHistoryResponse    TTL: 10m

use deadpool_redis::Pool as RedisPool;
use serde::{de::DeserializeOwned, Serialize};
use std::future::Future;

// ─── get_or_set ───────────────────────────────────────────────────────────────
/// Fetch `key` from Redis as JSON. On a miss, call `loader()`, store the
/// result with `ttl_secs` expiry, then return it.
pub async fn get_or_set<T, Fut, F>(
    pool:     &RedisPool,
    key:      &str,
    ttl_secs: u64,
    loader:   F,
) -> anyhow::Result<T>
where
    T: Serialize + DeserializeOwned,
    F: FnOnce() -> Fut,
    Fut: Future<Output = anyhow::Result<T>>,
{
    let mut conn = pool.get().await
        .map_err(|e| anyhow::anyhow!("Redis pool error: {}", e))?;

    // ── Cache lookup ──────────────────────────────────────────────────────────
    let cached: Option<String> = redis::cmd("GET")
        .arg(key)
        .query_async::<_, Option<String>>(&mut *conn)
        .await
        .unwrap_or(None);

    if let Some(json) = cached {
        if let Ok(val) = serde_json::from_str::<T>(&json) {
            tracing::debug!(key, "Cache HIT");
            return Ok(val);
        }
    }

    // ── Cache miss ────────────────────────────────────────────────────────────
    tracing::debug!(key, "Cache MISS — loading from DB");
    let value = loader().await?;
    let json  = serde_json::to_string(&value)?;

    redis::cmd("SET")
        .arg(key)
        .arg(json)
        .arg("EX")
        .arg(ttl_secs)
        .query_async::<_, ()>(&mut *conn)
        .await
        .map_err(|e| anyhow::anyhow!("Redis SET error: {}", e))?;

    Ok(value)
}

// ─── invalidate ───────────────────────────────────────────────────────────────
/// Delete one or more exact cache keys.
pub async fn invalidate(pool: &RedisPool, keys: &[&str]) -> anyhow::Result<()> {
    if keys.is_empty() { return Ok(()); }
    let mut conn = pool.get().await
        .map_err(|e| anyhow::anyhow!("Redis pool error: {}", e))?;

    for key in keys {
        redis::cmd("DEL")
            .arg(*key)
            .query_async::<_, ()>(&mut *conn)
            .await
            .unwrap_or(()); // non-fatal
        tracing::debug!(key, "Cache DEL");
    }
    Ok(())
}

// ─── invalidate_prefix ───────────────────────────────────────────────────────
/// Scan-and-delete all keys that start with `prefix` (safe on large Redis).
/// Public API for future use — e.g. bulk-purge all `comm:history:*` on data reset.
#[allow(dead_code)]
pub async fn invalidate_prefix(pool: &RedisPool, prefix: &str) -> anyhow::Result<()> {
    let mut conn = pool.get().await
        .map_err(|e| anyhow::anyhow!("Redis pool error: {}", e))?;

    let pattern = format!("{}*", prefix);
    let mut cursor: u64 = 0;

    loop {
        let (next_cursor, keys): (u64, Vec<String>) = redis::cmd("SCAN")
            .arg(cursor)
            .arg("MATCH")
            .arg(&pattern)
            .arg("COUNT")
            .arg(100u64)
            .query_async::<_, (u64, Vec<String>)>(&mut *conn)
            .await
            .map_err(|e| anyhow::anyhow!("Redis SCAN error: {}", e))?;

        for key in &keys {
            redis::cmd("DEL")
                .arg(key.as_str())
                .query_async::<_, ()>(&mut *conn)
                .await
                .unwrap_or(());
        }

        cursor = next_cursor;
        if cursor == 0 { break; }
    }
    Ok(())
}
