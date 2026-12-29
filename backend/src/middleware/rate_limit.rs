use std::time::Instant;

use axum::body::Body;
use axum::extract::State;
use axum::http::Request;
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use tokio::sync::Mutex;

use crate::error::AppError;
use crate::state::AppState;

struct BucketState {
    tokens: f64,
    last_refill: Instant,
}

/// Simple token-bucket rate limiter protecting upstream APIs from accidental bursts.
pub struct RateLimiter {
    refill_per_sec: f64,
    burst: f64,
    state: Mutex<BucketState>,
}

impl RateLimiter {
    pub fn new(per_sec: u32, burst: u32) -> Self {
        let burst_f = burst.max(1) as f64;
        Self {
            refill_per_sec: per_sec.max(1) as f64,
            burst: burst_f,
            state: Mutex::new(BucketState {
                tokens: burst_f,
                last_refill: Instant::now(),
            }),
        }
    }

    /// Returns Ok(()) when allowed, or Err(retry_after_secs) when rate-limited.
    pub async fn try_acquire(&self) -> Result<(), u64> {
        let mut bucket = self.state.lock().await;
        let now = Instant::now();
        let elapsed = now.duration_since(bucket.last_refill).as_secs_f64();
        bucket.last_refill = now;
        bucket.tokens = (bucket.tokens + elapsed * self.refill_per_sec).min(self.burst);

        if bucket.tokens >= 1.0 {
            bucket.tokens -= 1.0;
            Ok(())
        } else {
            let needed = 1.0 - bucket.tokens;
            let wait_secs = (needed / self.refill_per_sec).ceil() as u64;
            Err(wait_secs.max(1))
        }
    }
}

pub async fn rate_limit_middleware(
    State(state): State<AppState>,
    req: Request<Body>,
    next: Next,
) -> Response {
    match state.rate_limiter.try_acquire().await {
        Ok(()) => next.run(req).await,
        Err(retry_after_secs) => AppError::RateLimited { retry_after_secs }.into_response(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn enforces_burst_limit() {
        let limiter = RateLimiter::new(1, 2);
        assert!(limiter.try_acquire().await.is_ok());
        assert!(limiter.try_acquire().await.is_ok());
        assert!(limiter.try_acquire().await.is_err());
    }
}
