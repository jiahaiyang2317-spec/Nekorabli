use std::sync::Arc;
use std::time::Instant;

use serde_json::Value;

use crate::cache::MemoryCache;
use crate::client::BilibiliClient;
use crate::config::AppConfig;
use crate::cookie::CookieManager;
use crate::error::AppError;
use crate::middleware::rate_limit::RateLimiter;

#[derive(Clone)]
#[allow(dead_code)]
pub struct AppState {
    pub config: Arc<AppConfig>,
    pub cookies: Arc<CookieManager>,
    pub client: BilibiliClient,
    pub cache: Arc<MemoryCache<Value>>,
    pub rate_limiter: Arc<RateLimiter>,
    pub started_at: Instant,
}

impl AppState {
    pub fn build(config: AppConfig, initial_cookie: Option<String>) -> Result<Self, AppError> {
        let cookies = Arc::new(CookieManager::new(initial_cookie));
        let client = BilibiliClient::new(
            config.bilibili_api_base.clone(),
            config.request_timeout(),
            Arc::clone(&cookies),
        )?;
        let cache = Arc::new(MemoryCache::new(config.cache_ttl()));
        let rate_limiter = Arc::new(RateLimiter::new(
            config.rate_limit_per_sec,
            config.rate_limit_burst,
        ));

        Ok(Self {
            config: Arc::new(config),
            cookies,
            client,
            cache,
            rate_limiter,
            started_at: Instant::now(),
        })
    }
}
