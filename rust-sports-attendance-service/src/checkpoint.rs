// rust-sports-attendance-service/src/checkpoint.rs
use chrono::{DateTime, TimeZone, Utc};
use deadpool_redis::Pool as RedisPool;

pub const CHECKPOINT_KEY: &str = "lastSyncSportsAttendance";
pub const FAILED_STUDENTS_KEY: &str = "attendance:failed_students";

/// Fetches the lastSync timestamp from Redis.
/// Returns 1970-01-01T00:00:00Z if no key exists (initial run).
pub async fn get_last_sync(pool: &RedisPool) -> anyhow::Result<DateTime<Utc>> {
    let mut conn = pool.get().await.map_err(|e| anyhow::anyhow!("Redis pool error: {}", e))?;

    let val: Option<String> = redis::cmd("GET")
        .arg(CHECKPOINT_KEY)
        .query_async(&mut *conn)
        .await
        .unwrap_or(None);

    match val {
        Some(s) if !s.trim().is_empty() => {
            match DateTime::parse_from_rfc3339(s.trim()) {
                Ok(dt) => Ok(dt.with_timezone(&Utc)),
                Err(_) => {
                    // Fallback to parsing naive or other ISO formats
                    match chrono::DateTime::parse_from_str(s.trim(), "%Y-%m-%dT%H:%M:%S%.fZ") {
                        Ok(dt) => Ok(dt.with_timezone(&Utc)),
                        Err(err) => {
                            tracing::warn!(raw = %s, ?err, "Failed to parse lastSync timestamp, using epoch");
                            Ok(Utc.timestamp_opt(0, 0).unwrap())
                        }
                    }
                }
            }
        }
        _ => {
            tracing::info!("No prior lastSync checkpoint found — defaulting to epoch for full sync");
            Ok(Utc.timestamp_opt(0, 0).unwrap())
        }
    }
}

/// Updates the lastSync checkpoint in Redis to the given timestamp in ISO-8601 format.
pub async fn set_last_sync(pool: &RedisPool, timestamp: DateTime<Utc>) -> anyhow::Result<()> {
    let mut conn = pool.get().await.map_err(|e| anyhow::anyhow!("Redis pool error: {}", e))?;
    let iso = timestamp.to_rfc3339_opts(chrono::SecondsFormat::Millis, true);

    redis::cmd("SET")
        .arg(CHECKPOINT_KEY)
        .arg(&iso)
        .query_async::<_, ()>(&mut *conn)
        .await
        .map_err(|e| anyhow::anyhow!("Redis SET lastSync error: {}", e))?;

    tracing::info!(checkpoint = %iso, "Updated lastSyncSportsAttendance checkpoint");
    Ok(())
}

/// Retrieves all student numbers currently in the failed retry queue.
pub async fn get_failed_students(pool: &RedisPool) -> anyhow::Result<Vec<String>> {
    let mut conn = pool.get().await.map_err(|e| anyhow::anyhow!("Redis pool error: {}", e))?;

    let members: Vec<String> = redis::cmd("SMEMBERS")
        .arg(FAILED_STUDENTS_KEY)
        .query_async(&mut *conn)
        .await
        .unwrap_or_default();

    Ok(members)
}

/// Adds a student to the failed retry queue so they are not skipped in subsequent runs.
pub async fn add_failed_student(pool: &RedisPool, stu_num: &str) -> anyhow::Result<()> {
    let mut conn = pool.get().await.map_err(|e| anyhow::anyhow!("Redis pool error: {}", e))?;

    let _: Result<(), _> = redis::cmd("SADD")
        .arg(FAILED_STUDENTS_KEY)
        .arg(stu_num.trim())
        .query_async(&mut *conn)
        .await;

    tracing::warn!(stu_num, "Added student to failed retry queue");
    Ok(())
}

/// Removes a student from the failed retry queue upon successful rebuild.
pub async fn remove_failed_student(pool: &RedisPool, stu_num: &str) -> anyhow::Result<()> {
    let mut conn = pool.get().await.map_err(|e| anyhow::anyhow!("Redis pool error: {}", e))?;

    let _: Result<(), _> = redis::cmd("SREM")
        .arg(FAILED_STUDENTS_KEY)
        .arg(stu_num.trim())
        .query_async(&mut *conn)
        .await;

    Ok(())
}
