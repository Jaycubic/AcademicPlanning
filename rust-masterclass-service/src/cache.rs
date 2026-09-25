// rust-masterclass-service/src/cache.rs
// Lightweight in-memory / cache helper for rate limiting or student lookups.

use std::sync::Arc;
use tokio::sync::RwLock;
use std::collections::HashMap;
use std::time::{Duration, Instant};

#[derive(Clone, Default)]
pub struct CacheService {
    _store: Arc<RwLock<HashMap<String, (String, Instant)>>>,
}

impl CacheService {
    #[allow(dead_code)]
    pub fn new() -> Self {
        Self {
            _store: Arc::new(RwLock::new(HashMap::new())),
        }
    }

    #[allow(dead_code)]
    pub async fn get(&self, key: &str) -> Option<String> {
        let store = self._store.read().await;
        if let Some((val, expiry)) = store.get(key) {
            if Instant::now() < *expiry {
                return Some(val.clone());
            }
        }
        None
    }

    #[allow(dead_code)]
    pub async fn set(&self, key: &str, val: String, ttl: Duration) {
        let mut store = self._store.write().await;
        store.insert(key.to_string(), (val, Instant::now() + ttl));
    }
}
