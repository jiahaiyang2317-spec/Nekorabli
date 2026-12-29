use std::env;
use std::net::IpAddr;
use std::time::Duration;

#[derive(Debug, Clone)]
pub struct AppConfig {
    pub host: IpAddr,
    pub port: u16,
    pub timeout_secs: u64,
    pub rate_limit_per_sec: u32,
    pub rate_limit_burst: u32,
    pub cache_ttl_secs: u64,
    pub cors_origins: Vec<String>,
    pub bilibili_api_base: String,
}

impl AppConfig {
    pub fn from_env() -> (Self, Option<String>) {
        let env_either = |primary: &str, legacy: &str| {
            env::var(primary).ok().or_else(|| env::var(legacy).ok())
        };

        let host = env_either("NEKORABLI_HOST", "NEKOBILI_HOST")
            .and_then(|v| v.parse().ok())
            .unwrap_or_else(|| "127.0.0.1".parse().expect("valid default IP"));

        let port = env_either("NEKORABLI_PORT", "NEKOBILI_PORT")
            .and_then(|v| v.parse().ok())
            .unwrap_or(3001);

        let timeout_secs = env_either("NEKORABLI_TIMEOUT_SECS", "NEKOBILI_TIMEOUT_SECS")
            .and_then(|v| v.parse().ok())
            .filter(|&v| v > 0)
            .unwrap_or(10);

        let rate_limit_per_sec = env_either("NEKORABLI_RATE_LIMIT_PER_SEC", "NEKOBILI_RATE_LIMIT_PER_SEC")
            .and_then(|v| v.parse().ok())
            .filter(|&v| v > 0)
            .unwrap_or(10);

        let rate_limit_burst = env_either("NEKORABLI_RATE_LIMIT_BURST", "NEKOBILI_RATE_LIMIT_BURST")
            .and_then(|v| v.parse().ok())
            .filter(|&v| v > 0)
            .unwrap_or(20);

        let cache_ttl_secs = env_either("NEKORABLI_CACHE_TTL_SECS", "NEKOBILI_CACHE_TTL_SECS")
            .and_then(|v| v.parse().ok())
            .unwrap_or(60);

        let cors_origins = env_either("NEKORABLI_CORS_ORIGINS", "NEKOBILI_CORS_ORIGINS")
            .unwrap_or_else(|| "http://localhost:5173,http://127.0.0.1:5173".to_string())
            .split(',')
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned)
            .collect();

        let bilibili_api_base = env_either("NEKORABLI_BILIBILI_API_BASE", "NEKOBILI_BILIBILI_API_BASE")
            .unwrap_or_else(|| "https://api.bilibili.com".to_string());

        // Cookie is returned separately so it is stored only in CookieManager and never logged via AppConfig Debug.
        let initial_cookie = env::var("BILIBILI_COOKIE")
            .ok()
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty());

        let config = Self {
            host,
            port,
            timeout_secs,
            rate_limit_per_sec,
            rate_limit_burst,
            cache_ttl_secs,
            cors_origins,
            bilibili_api_base,
        };

        (config, initial_cookie)
    }

    pub fn request_timeout(&self) -> Duration {
        Duration::from_secs(self.timeout_secs)
    }

    pub fn cache_ttl(&self) -> Duration {
        Duration::from_secs(self.cache_ttl_secs)
    }
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            host: "127.0.0.1".parse().expect("valid default IP"),
            port: 3001,
            timeout_secs: 10,
            rate_limit_per_sec: 10,
            rate_limit_burst: 20,
            cache_ttl_secs: 60,
            cors_origins: vec![
                "http://localhost:5173".to_string(),
                "http://127.0.0.1:5173".to_string(),
            ],
            bilibili_api_base: "https://api.bilibili.com".to_string(),
        }
    }
}
