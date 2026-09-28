// rust-sports-attendance-service/src/lock.rs
use deadpool_redis::Pool as RedisPool;
use uuid::Uuid;

pub const DEFAULT_LOCK_KEY: &str = "attendance:generation:lock";
pub const RUNNING_FLAG_KEY: &str = "attendance:is_running";

const SAFE_RELEASE_LUA: &str = r#"
if redis.call("get", KEYS[1]) == ARGV[1] then
    return redis.call("del", KEYS[1])
else
    return 0
end
"#;

pub struct DistributedLock {
    pub key: String,
    pub token: String,
}

impl DistributedLock {
    /// Attempts to acquire an atomic distributed lock with a TTL.
    /// Returns Some(DistributedLock) if acquired, None if another process holds it.
    pub async fn try_acquire(
        pool: &RedisPool,
        key: &str,
        ttl_secs: usize,
    ) -> anyhow::Result<Option<Self>> {
        let mut conn = pool.get().await.map_err(|e| anyhow::anyhow!("Redis pool error: {}", e))?;
        let token = Uuid::new_v4().to_string();

        let acquired: Option<String> = redis::cmd("SET")
            .arg(key)
            .arg(&token)
            .arg("NX")
            .arg("EX")
            .arg(ttl_secs)
            .query_async(&mut *conn)
            .await?;

        if acquired.as_deref() == Some("OK") {
            // Also set running flag for Node.js / monitoring queries
            let _: Result<(), _> = redis::cmd("SET")
                .arg(RUNNING_FLAG_KEY)
                .arg("1")
                .arg("EX")
                .arg(ttl_secs)
                .query_async(&mut *conn)
                .await;

            tracing::info!(key, ttl_secs, token = %token, "Distributed lock acquired");
            Ok(Some(DistributedLock {
                key: key.to_string(),
                token,
            }))
        } else {
            tracing::warn!(key, "Distributed lock is already held by another process/run");
            Ok(None)
        }
    }

    /// Releases the distributed lock safely using a Lua script to avoid
    /// deleting a lock acquired by another process if our TTL expired.
    pub async fn release(self, pool: &RedisPool) -> anyhow::Result<()> {
        let mut conn = pool.get().await.map_err(|e| anyhow::anyhow!("Redis pool error: {}", e))?;

        let res: i32 = redis::cmd("EVAL")
            .arg(SAFE_RELEASE_LUA)
            .arg(1)
            .arg(&self.key)
            .arg(&self.token)
            .query_async(&mut *conn)
            .await
            .unwrap_or(0);

        // Also clean up running flag
        let _: Result<(), _> = redis::cmd("DEL")
            .arg(RUNNING_FLAG_KEY)
            .query_async(&mut *conn)
            .await;

        if res == 1 {
            tracing::info!(key = %self.key, "Distributed lock released successfully");
        } else {
            tracing::warn!(key = %self.key, "Distributed lock had already expired or changed ownership");
        }

        Ok(())
    }
}
