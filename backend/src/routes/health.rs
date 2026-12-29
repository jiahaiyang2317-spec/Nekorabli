use axum::extract::State;
use axum::Json;
use serde::Serialize;

use crate::state::AppState;

#[derive(Debug, Serialize)]
pub struct HealthResponse {
    pub service: &'static str,
    pub version: &'static str,
    pub status: &'static str,
    pub phase: u8,
    pub phase_label: &'static str,
    pub uptime_secs: u64,
    pub features: FeatureFlags,
    pub proxy: ProxySummary,
}

#[derive(Debug, Serialize)]
pub struct FeatureFlags {
    pub recommendation_feed: bool,
    pub search: bool,
    pub up_profile: bool,
    pub video_playback: bool,
    pub dash_playback: bool,
    pub comments: bool,
    pub comment_post: bool,
    pub danmaku: bool,
}

#[derive(Debug, Serialize)]
pub struct ProxySummary {
    pub timeout_secs: u64,
    pub cache_ttl_secs: u64,
    pub rate_limit_per_sec: u32,
    pub rate_limit_burst: u32,
    pub cookie_configured: bool,
}

pub async fn get_health(State(state): State<AppState>) -> Json<HealthResponse> {
    let cookie_configured = state.cookies.is_configured().await;
    let comment_post = state.cookies.can_post_comment().await;

    Json(HealthResponse {
        service: "nekorabli-backend",
        version: env!("CARGO_PKG_VERSION"),
        status: "ok",
        phase: 6,
        phase_label: "Nekorabli 全部阶段已完成（含 DASH/dash.js 升级）",
        uptime_secs: state.started_at.elapsed().as_secs(),
        features: FeatureFlags {
            recommendation_feed: true,
            search: true,
            up_profile: true,
            video_playback: true,
            dash_playback: true,
            comments: true,
            comment_post,
            danmaku: true,
        },
        proxy: ProxySummary {
            timeout_secs: state.config.timeout_secs,
            cache_ttl_secs: state.config.cache_ttl_secs,
            rate_limit_per_sec: state.config.rate_limit_per_sec,
            rate_limit_burst: state.config.rate_limit_burst,
            cookie_configured,
        },
    })
}
