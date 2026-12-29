use std::fmt;
use tokio::sync::RwLock;

/// Holds an optional user-authorized Bilibili Cookie strictly on the server side.
/// Debug formatting never exposes the underlying credential string.
pub struct CookieManager {
    inner: RwLock<Option<String>>,
}

#[allow(dead_code)]
impl CookieManager {
    pub fn new(initial: Option<String>) -> Self {
        let sanitized = initial
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        Self {
            inner: RwLock::new(sanitized),
        }
    }

    pub async fn is_configured(&self) -> bool {
        self.inner.read().await.is_some()
    }

    pub async fn header_value(&self) -> Option<String> {
        self.inner.read().await.clone()
    }

    /// Reads a single cookie key/value strictly server-side (e.g., `bili_jct` CSRF token).
    pub async fn cookie_field(&self, key: &str) -> Option<String> {
        let raw = self.inner.read().await;
        let header = raw.as_deref()?;
        for part in header.split(';') {
            let trimmed = part.trim();
            if let Some((k, v)) = trimmed.split_once('=') {
                if k.trim() == key && !v.trim().is_empty() {
                    return Some(v.trim().to_string());
                }
            }
        }
        None
    }

    /// Returns true only when both `SESSDATA` and `bili_jct` are present for write actions.
    pub async fn can_post_comment(&self) -> bool {
        self.cookie_field("SESSDATA").await.is_some()
            && self.cookie_field("bili_jct").await.is_some()
    }

    pub async fn set(&self, cookie: Option<String>) {
        let sanitized = cookie
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        *self.inner.write().await = sanitized;
    }

    pub async fn clear(&self) {
        *self.inner.write().await = None;
    }
}

impl fmt::Debug for CookieManager {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let configured = self
            .inner
            .try_read()
            .map(|guard| guard.is_some())
            .unwrap_or(false);
        f.debug_struct("CookieManager")
            .field("configured", &configured)
            .finish()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn redacts_cookie_in_debug_output() {
        let manager = CookieManager::new(Some("SESSDATA=super-secret-value".to_string()));
        assert!(manager.is_configured().await);
        assert!(!manager.can_post_comment().await);

        let dbg = format!("{manager:?}");
        assert!(dbg.contains("configured: true"));
        assert!(!dbg.contains("super-secret-value"));
        assert!(!dbg.contains("SESSDATA"));
    }

    #[tokio::test]
    async fn extracts_csrf_and_checks_post_capability() {
        let manager = CookieManager::new(Some("SESSDATA=abc; bili_jct=xyz123".to_string()));
        assert_eq!(manager.cookie_field("bili_jct").await.as_deref(), Some("xyz123"));
        assert!(manager.can_post_comment().await);
    }

    #[tokio::test]
    async fn ignores_blank_cookie() {
        let manager = CookieManager::new(Some("   ".to_string()));
        assert!(!manager.is_configured().await);
        assert_eq!(manager.header_value().await, None);
    }
}
