// src/cache.rs
// Async Redis caching + token management for the photo portal.
//
// Keys used by this service:
//   photo_token:{student_id}  → JWT string              TTL: 1200s (20 min)
//   photo_rl:{ip}             → attempt count            TTL: 900s  (15 min)
//   photo_used:{student_id}   → "1" (token was consumed) TTL: 1200s

use deadpool_redis::Pool as RedisPool;
use serde::{de::DeserializeOwned, Serialize};
use std::future::Future;

// ─── get_or_set ───────────────────────────────────────────────────────────────
/// Fetch `key` from Redis as JSON. On a miss, call `loader()`, store the
/// result with `ttl_secs` expiry, then return it.
#[allow(dead_code)]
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

// ─── Token management ─────────────────────────────────────────────────────────

/// Store a portal token in Redis with 20-minute TTL.
pub async fn store_token(pool: &RedisPool, student_id: u32, token: &str) -> anyhow::Result<()> {
    let mut conn = pool.get().await
        .map_err(|e| anyhow::anyhow!("Redis pool error: {}", e))?;
    let key = format!("photo_token:{}", student_id);

    redis::cmd("SET")
        .arg(&key)
        .arg(token)
        .arg("EX")
        .arg(1200u64) // 20 minutes
        .query_async::<_, ()>(&mut *conn)
        .await
        .map_err(|e| anyhow::anyhow!("Redis SET error: {}", e))?;

    tracing::info!(student_id, "Portal token stored");
    Ok(())
}

/// Check if a token exists (not revoked) for the given student ID.
pub async fn token_exists(pool: &RedisPool, student_id: u32) -> anyhow::Result<bool> {
    let mut conn = pool.get().await
        .map_err(|e| anyhow::anyhow!("Redis pool error: {}", e))?;
    let key = format!("photo_token:{}", student_id);

    let exists: bool = redis::cmd("EXISTS")
        .arg(&key)
        .query_async::<_, bool>(&mut *conn)
        .await
        .unwrap_or(false);

    Ok(exists)
}

/// Revoke a token (delete from Redis) — called after successful upload.
pub async fn revoke_token(pool: &RedisPool, student_id: u32) -> anyhow::Result<()> {
    let mut conn = pool.get().await
        .map_err(|e| anyhow::anyhow!("Redis pool error: {}", e))?;
    let key = format!("photo_token:{}", student_id);

    redis::cmd("DEL")
        .arg(&key)
        .query_async::<_, ()>(&mut *conn)
        .await
        .unwrap_or(());

    tracing::info!(student_id, "Portal token revoked");
    Ok(())
}

// ─── Rate limiting ────────────────────────────────────────────────────────────

/// Increment rate limit counter for an IP. Returns current count.
/// Window: 15 minutes, max: 5 attempts.
pub async fn check_rate_limit(pool: &RedisPool, ip: &str) -> anyhow::Result<(u32, bool)> {
    let mut conn = pool.get().await
        .map_err(|e| anyhow::anyhow!("Redis pool error: {}", e))?;
    let key = format!("photo_rl:{}", ip);

    // INCR atomically
    let count: u32 = redis::cmd("INCR")
        .arg(&key)
        .query_async::<_, u32>(&mut *conn)
        .await
        .unwrap_or(1);

    // Set TTL on first increment
    if count == 1 {
        redis::cmd("EXPIRE")
            .arg(&key)
            .arg(900u64) // 15 minutes
            .query_async::<_, ()>(&mut *conn)
            .await
            .unwrap_or(());
    }

    let allowed = count <= 5;
    if !allowed {
        tracing::warn!(ip, count, "Rate limit exceeded for photo portal validate");
    }

    Ok((count, allowed))
}

// ─── Cache invalidation ──────────────────────────────────────────────────────

/// Flush studentInfo and studentsForPDF cache keys so updated data
/// (DOB, BloodGroup) is immediately visible in the admin dashboard.
pub async fn flush_student_cache(pool: &RedisPool) -> anyhow::Result<()> {
    let mut conn = pool.get().await
        .map_err(|e| anyhow::anyhow!("Redis pool error: {}", e))?;

    // Scan-and-delete studentInfo:* keys
    for prefix in &["studentInfo:", "studentsForPDF:"] {
        let pattern = format!("{}*", prefix);
        let mut cursor: u64 = 0;
        loop {
            let (next_cursor, keys): (u64, Vec<String>) = redis::cmd("SCAN")
                .arg(cursor)
                .arg("MATCH")
                .arg(&pattern)
                .arg("COUNT")
                .arg(200u64)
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
    }
    tracing::info!("Flushed studentInfo/studentsForPDF cache");
    Ok(())
}
