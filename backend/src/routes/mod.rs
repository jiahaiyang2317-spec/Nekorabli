pub mod comments;
pub mod danmaku;
pub mod feed;
pub mod health;
pub mod search;
pub mod up;
pub mod video;

use axum::http::{header, HeaderValue, Method};
use axum::middleware;
use axum::routing::get;
use axum::Router;
use tower_http::cors::CorsLayer;
use tower_http::trace::TraceLayer;

use crate::middleware::rate_limit::rate_limit_middleware;
use crate::state::AppState;

pub fn create_router(state: AppState) -> Router {
    let allowed_origins: Vec<HeaderValue> = state
        .config
        .cors_origins
        .iter()
        .filter_map(|origin| origin.parse::<HeaderValue>().ok())
        .collect();

    let cors = CorsLayer::new()
        .allow_origin(allowed_origins)
        .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
        .allow_headers([header::CONTENT_TYPE, header::ACCEPT, header::RANGE]);

    let api_routes = Router::new()
        .route("/health", get(health::get_health))
        .route("/feed", get(feed::get_feed))
        .route("/search", get(search::search))
        .route("/up/{mid}", get(up::get_up_profile))
        .route("/up/{mid}/videos", get(up::get_up_videos))
        .route("/video/{bvid}", get(video::get_video_detail))
        .route("/video/{bvid}/related", get(video::get_related_videos))
        .route("/video/{bvid}/playurl", get(video::get_playurl))
        .route(
            "/video/{bvid}/comments",
            get(comments::get_comments).post(comments::post_comment),
        )
        .route(
            "/video/{bvid}/comments/{root}/replies",
            get(comments::get_sub_replies),
        )
        .route("/video/{bvid}/danmaku", get(danmaku::get_danmaku))
        .layer(middleware::from_fn_with_state(
            state.clone(),
            rate_limit_middleware,
        ));

    // Stream proxies sit outside the JSON rate-limit bucket so timeline scrubbing and DASH segments never trip 429.
    let stream_routes = Router::new()
        .route("/video/stream", get(video::stream_video))
        .route("/video/mpd", get(video::get_dash_mpd))
        .route("/video/dash-stream", get(video::stream_dash_track));

    Router::new()
        .nest("/api", stream_routes.merge(api_routes))
        .layer(cors)
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}
