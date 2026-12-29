use std::collections::HashMap;
use std::time::{Duration, Instant};
use tokio::sync::RwLock;

struct CacheEntry<V> {
    value: V,
    expires_at: Instant,
}

/// Thread-safe in-memory TTL cache for reducing repeated upstream API calls.
pub struct MemoryCache<V> {
    default_ttl: Duration,
    entries: RwLock<HashMap<String, CacheEntry<V>>>,
}

#[allow(dead_code)]
impl<V: Clone> MemoryCache<V> {
    pub fn new(default_ttl: Duration) -> Self {
        Self {
            default_ttl,
            entries: RwLock::new(HashMap::new()),
        }
    }

    pub async fn get(&self, key: &str) -> Option<V> {
        let now = Instant::now();
        {
            let map = self.entries.read().await;
            let entry = map.get(key)?;
            if entry.expires_at > now {
                return Some(entry.value.clone());
            }
        }

        // Remove expired entry lazily on read.
        let mut map = self.entries.write().await;
        if let Some(entry) = map.get(key) {
            if entry.expires_at <= now {
                map.remove(key);
            }
        }
        None
    }

    pub async fn set(&self, key: impl Into<String>, value: V) {
        self.set_with_ttl(key, value, self.default_ttl).await;
    }

    pub async fn set_with_ttl(&self, key: impl Into<String>, value: V, ttl: Duration) {
        if ttl.is_zero() {
            return;
        }
        let mut map = self.entries.write().await;
        map.insert(
            key.into(),
            CacheEntry {
                value,
                expires_at: Instant::now() + ttl,
            },
        );
    }

    pub async fn remove(&self, key: &str) -> Option<V> {
        let mut map = self.entries.write().await;
        map.remove(key).map(|entry| entry.value)
    }

    pub async fn purge_expired(&self) -> usize {
        let now = Instant::now();
        let mut map = self.entries.write().await;
        let before = map.len();
        map.retain(|_, entry| entry.expires_at > now);
        before.saturating_sub(map.len())
    }

    pub async fn len(&self) -> usize {
        let map = self.entries.read().await;
        map.len()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn stores_and_expires_entries() {
        let cache = MemoryCache::new(Duration::from_millis(40));
        cache.set("k1", "v1".to_string()).await;
        assert_eq!(cache.get("k1").await.as_deref(), Some("v1"));

        tokio::time::sleep(Duration::from_millis(60)).await;
        assert_eq!(cache.get("k1").await, None);
        assert_eq!(cache.len().await, 0);
    }

    #[tokio::test]
    async fn skips_insert_when_ttl_is_zero() {
        let cache = MemoryCache::new(Duration::from_secs(0));
        cache.set("k1", "v1".to_string()).await;
        assert_eq!(cache.get("k1").await, None);
        assert_eq!(cache.len().await, 0);
    }
}
