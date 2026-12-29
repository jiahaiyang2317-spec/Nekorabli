mod cache;
mod client;
mod config;
mod cookie;
mod error;
mod middleware;
mod models;
mod routes;
mod state;

use std::net::SocketAddr;

use tokio::net::TcpListener;
use tracing::{info, warn};
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

use crate::config::AppConfig;
use crate::routes::create_router;
use crate::state::AppState;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    dotenvy::dotenv().ok();

    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "nekorabli_backend=info,tower_http=info".into()),
        )
        .with(tracing_subscriber::fmt::layer())
        .init();

    let (config, initial_cookie) = AppConfig::from_env();
    let addr = SocketAddr::from((config.host, config.port));
    let state = AppState::build(config, initial_cookie)?;
    let cookie_configured = state.cookies.is_configured().await;

    let app = create_router(state);
    let listener = TcpListener::bind(addr).await?;

    info!(
        %addr,
        phase = 6,
        cookie_configured,
        "Nekorabli backend started"
    );

    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await?;

    info!("Nekorabli backend shut down cleanly");
    Ok(())
}

async fn shutdown_signal() {
    let ctrl_c = async {
        if let Err(err) = tokio::signal::ctrl_c().await {
            warn!(error = %err, "Failed to install Ctrl+C handler");
        }
    };

    #[cfg(unix)]
    let terminate = async {
        match tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            Ok(mut sig) => {
                sig.recv().await;
            }
            Err(err) => warn!(error = %err, "Failed to install SIGTERM handler"),
        }
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::{to_bytes, Body};
    use axum::http::{Request, StatusCode};
    use axum::routing::get;
    use axum::{Json, Router};
    use serde_json::{json, Value};
    use tower::ServiceExt;

    fn test_app_with_base(base_url: String) -> axum::Router {
        let config = AppConfig {
            bilibili_api_base: base_url,
            ..AppConfig::default()
        };
        let state = AppState::build(config, None).expect("build test state");
        create_router(state)
    }

    async fn spawn_mock_upstream(router: Router) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, router).await.unwrap();
        });
        format!("http://{addr}")
    }

    #[tokio::test]
    async fn health_endpoint_reports_phase_six_without_secrets() {
        let response = test_app_with_base("http://127.0.0.1:9".to_string())
            .oneshot(
                Request::builder()
                    .uri("/api/health")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();

        assert_eq!(response.status(), StatusCode::OK);
        let body = to_bytes(response.into_body(), usize::MAX).await.unwrap();
        let json: Value = serde_json::from_slice(&body).unwrap();

        assert_eq!(json["service"], "nekorabli-backend");
        assert_eq!(json["status"], "ok");
        assert_eq!(json["phase"], 6);
        assert_eq!(json["features"]["recommendation_feed"], true);
        assert_eq!(json["features"]["search"], true);
        assert_eq!(json["features"]["up_profile"], true);
        assert_eq!(json["features"]["video_playback"], true);
        assert_eq!(json["features"]["dash_playback"], true);
        assert_eq!(json["features"]["comments"], true);
        assert_eq!(json["features"]["comment_post"], false);
        assert_eq!(json["features"]["danmaku"], true);
        assert_eq!(json["proxy"]["cookie_configured"], false);
        assert!(json["proxy"].get("cookie").is_none());
    }

    #[tokio::test]
    async fn feed_endpoint_rejects_unknown_category() {
        let response = test_app_with_base("http://127.0.0.1:9".to_string())
            .oneshot(
                Request::builder()
                    .uri("/api/feed?category=invalid_cat")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();

        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
        let body = to_bytes(response.into_body(), usize::MAX).await.unwrap();
        let json: Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(json["error"]["code"], "BAD_REQUEST");
    }

    #[tokio::test]
    async fn feed_recommend_normalizes_and_caches_upstream_data() {
        let mock = Router::new().route(
            "/x/web-interface/wbi/index/top/feed/rcmd",
            get(|| async {
                Json(json!({
                    "code": 0,
                    "message": "OK",
                    "data": {
                        "item": [
                            {
                                "goto": "ad",
                                "bvid": "BV_AD",
                                "title": "Skip Me",
                                "pic": "http://i0.hdslb.com/ad.jpg"
                            },
                            {
                                "goto": "av",
                                "bvid": "BV1abc123456",
                                "title": "真实测试结构视频",
                                "pic": "http://i2.hdslb.com/bfs/archive/sample.jpg",
                                "duration": 240,
                                "pubdate": 1797653100,
                                "owner": {
                                    "mid": 1001,
                                    "name": "测试创作者",
                                    "face": "http://i1.hdslb.com/bfs/face/avatar.jpg"
                                },
                                "stat": {
                                    "view": 15200,
                                    "danmaku": 120,
                                    "like": 890
                                },
                                "rcmd_reason": { "content": "点赞飙升" }
                            }
                        ]
                    }
                }))
            }),
        );

        let base = spawn_mock_upstream(mock).await;
        let app = test_app_with_base(base);

        // First call hits upstream
        let res1 = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/feed?category=recommend&page=1&page_size=12")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res1.status(), StatusCode::OK);
        let json1: Value = serde_json::from_slice(
            &to_bytes(res1.into_body(), usize::MAX).await.unwrap(),
        )
        .unwrap();
        assert_eq!(json1["source"], "wbi_rcmd");
        assert_eq!(json1["cached"], false);
        assert_eq!(json1["items"].as_array().unwrap().len(), 1);
        assert_eq!(
            json1["items"][0]["cover"],
            "https://i2.hdslb.com/bfs/archive/sample.jpg"
        );
        assert_eq!(json1["items"][0]["reason"], "点赞飙升");

        // Second call serves from memory cache
        let res2 = app
            .oneshot(
                Request::builder()
                    .uri("/api/feed?category=recommend&page=1&page_size=12")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res2.status(), StatusCode::OK);
        let json2: Value = serde_json::from_slice(
            &to_bytes(res2.into_body(), usize::MAX).await.unwrap(),
        )
        .unwrap();
        assert_eq!(json2["cached"], true);
    }

    #[tokio::test]
    async fn feed_ranking_slices_cached_list_by_page() {
        let items: Vec<Value> = (1..=5)
            .map(|i| {
                json!({
                    "bvid": format!("BV1rank0000{i}"),
                    "title": format!("Video {i}"),
                    "pic": "http://i0.hdslb.com/c.jpg",
                    "duration": 60 * i,
                    "pubdate": 1797600000 + i,
                    "tname": "知识",
                    "owner": { "mid": i, "name": format!("UP{i}") },
                    "stat": { "view": 100 * i, "danmaku": i }
                })
            })
            .collect();

        let mock = Router::new().route(
            "/x/web-interface/ranking/v2",
            get(move || {
                let items = items.clone();
                async move {
                    Json(json!({
                        "code": 0,
                        "message": "OK",
                        "data": { "list": items }
                    }))
                }
            }),
        );

        let base = spawn_mock_upstream(mock).await;
        let app = test_app_with_base(base);

        let res1 = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/feed?category=knowledge&page=1&page_size=2")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res1.status(), StatusCode::OK);
        let j1: Value = serde_json::from_slice(
            &to_bytes(res1.into_body(), usize::MAX).await.unwrap(),
        )
        .unwrap();
        assert_eq!(j1["source"], "ranking_v2");
        assert_eq!(j1["items"].as_array().unwrap().len(), 2);
        assert_eq!(j1["has_more"], true);
        assert_eq!(j1["cached"], false);

        let res3 = app
            .oneshot(
                Request::builder()
                    .uri("/api/feed?category=knowledge&page=3&page_size=2")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        let j3: Value = serde_json::from_slice(
            &to_bytes(res3.into_body(), usize::MAX).await.unwrap(),
        )
        .unwrap();
        assert_eq!(j3["items"].as_array().unwrap().len(), 1);
        assert_eq!(j3["has_more"], false);
        assert_eq!(j3["cached"], true);
    }

    #[tokio::test]
    async fn feed_surfaces_upstream_nonzero_code_as_502() {
        let mock = Router::new().route(
            "/x/web-interface/popular",
            get(|| async {
                Json(json!({
                    "code": -352,
                    "message": "风控校验失败",
                    "data": null
                }))
            }),
        );

        let base = spawn_mock_upstream(mock).await;
        let app = test_app_with_base(base);

        let res = app
            .oneshot(
                Request::builder()
                    .uri("/api/feed?category=popular&page=1")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::BAD_GATEWAY);
        let json: Value = serde_json::from_slice(
            &to_bytes(res.into_body(), usize::MAX).await.unwrap(),
        )
        .unwrap();
        assert_eq!(json["error"]["code"], "UPSTREAM_ERROR");
        assert!(json["error"]["message"].as_str().unwrap().contains("-352"));
    }

    #[tokio::test]
    async fn search_rejects_blank_keyword() {
        let res = test_app_with_base("http://127.0.0.1:9".to_string())
            .oneshot(
                Request::builder()
                    .uri("/api/search?keyword=%20%20&type=video")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::BAD_REQUEST);
    }

    #[tokio::test]
    async fn search_video_strips_html_and_caches() {
        let mock = Router::new().route(
            "/x/web-interface/wbi/search/type",
            get(|| async {
                Json(json!({
                    "code": 0,
                    "message": "OK",
                    "data": {
                        "page": 1,
                        "pagesize": 20,
                        "numResults": 1,
                        "numPages": 1,
                        "result": [
                            {
                                "bvid": "BV1srch12345",
                                "title": "<em class=\"keyword\">Rust</em> 实战教程",
                                "pic": "//i0.hdslb.com/bfs/archive/rust.jpg",
                                "duration": "12:34",
                                "mid": 42,
                                "author": "Rust酱",
                                "upic": "https://i1.hdslb.com/face.jpg",
                                "play": 5500,
                                "video_review": 88,
                                "pubdate": 1797600000,
                                "typename": "科技"
                            }
                        ]
                    }
                }))
            }),
        );

        let app = test_app_with_base(spawn_mock_upstream(mock).await);
        let res1 = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/search?keyword=Rust&type=video&order=click&page=1")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res1.status(), StatusCode::OK);
        let j1: Value = serde_json::from_slice(
            &to_bytes(res1.into_body(), usize::MAX).await.unwrap(),
        )
        .unwrap();
        assert_eq!(j1["videos"][0]["title"], "Rust 实战教程");
        assert_eq!(j1["videos"][0]["duration_secs"], 754);
        assert_eq!(
            j1["videos"][0]["cover"],
            "https://i0.hdslb.com/bfs/archive/rust.jpg"
        );
        assert_eq!(j1["cached"], false);

        let res2 = app
            .oneshot(
                Request::builder()
                    .uri("/api/search?keyword=Rust&type=video&order=click&page=1")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        let j2: Value = serde_json::from_slice(
            &to_bytes(res2.into_body(), usize::MAX).await.unwrap(),
        )
        .unwrap();
        assert_eq!(j2["cached"], true);
    }

    #[tokio::test]
    async fn up_videos_falls_back_to_public_collections_on_403() {
        let mock = Router::new()
            .route(
                "/x/web-interface/card",
                get(|| async {
                    Json(json!({
                        "code": 0,
                        "message": "OK",
                        "data": {
                            "card": {
                                "mid": "14229967",
                                "name": "一数",
                                "face": "http://i0.hdslb.com/face.jpg",
                                "sign": "数学学习资源",
                                "fans": 1000,
                                "friend": 13,
                                "Official": { "title": "2025百大UP主" },
                                "level_info": { "current_level": 6 }
                            },
                            "archive_count": 897,
                            "article_count": 10,
                            "follower": 27000000,
                            "like_num": 50000000
                        }
                    }))
                }),
            )
            .route(
                "/x/space/wbi/arc/search",
                get(|| async {
                    Json(json!({
                        "code": -403,
                        "message": "访问权限不足",
                        "data": null
                    }))
                }),
            )
            .route(
                "/x/polymer/web-space/home/seasons_series",
                get(|| async {
                    Json(json!({
                        "code": 0,
                        "message": "OK",
                        "data": {
                            "items_lists": {
                                "seasons_list": [
                                    {
                                        "archives": [
                                            {
                                                "bvid": "BV1low",
                                                "title": "较低播放",
                                                "pic": "http://i0.hdslb.com/1.jpg",
                                                "duration": 60,
                                                "pubdate": 1790000000,
                                                "stat": { "view": 100, "danmaku": 1 }
                                            },
                                            {
                                                "bvid": "BV1high",
                                                "title": "较高播放",
                                                "pic": "http://i0.hdslb.com/2.jpg",
                                                "duration": 120,
                                                "pubdate": 1780000000,
                                                "stat": { "view": 9000, "danmaku": 50 }
                                            }
                                        ]
                                    }
                                ],
                                "series_list": [
                                    {
                                        "archives": [
                                            {
                                                "bvid": "BV1high",
                                                "title": "重复项应去重",
                                                "pic": "http://i0.hdslb.com/2.jpg",
                                                "duration": 120,
                                                "pubdate": 1780000000,
                                                "stat": { "view": 9000, "danmaku": 50 }
                                            }
                                        ]
                                    }
                                ]
                            }
                        }
                    }))
                }),
            );

        let app = test_app_with_base(spawn_mock_upstream(mock).await);
        let profile_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/up/14229967")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(profile_res.status(), StatusCode::OK);
        let profile: Value = serde_json::from_slice(
            &to_bytes(profile_res.into_body(), usize::MAX).await.unwrap(),
        )
        .unwrap();
        assert_eq!(profile["name"], "一数");
        assert_eq!(profile["follower"], 27000000);
        assert_eq!(profile["level"], 6);

        let videos_res = app
            .oneshot(
                Request::builder()
                    .uri("/api/up/14229967/videos?order=click&page=1&page_size=20")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(videos_res.status(), StatusCode::OK);
        let videos: Value = serde_json::from_slice(
            &to_bytes(videos_res.into_body(), usize::MAX).await.unwrap(),
        )
        .unwrap();
        assert_eq!(videos["is_partial"], true);
        assert_eq!(videos["source"], "seasons_series");
        assert_eq!(videos["items"].as_array().unwrap().len(), 2);
        assert_eq!(videos["items"][0]["bvid"], "BV1high");
        assert_eq!(videos["items"][0]["author_name"], "一数");
        assert!(videos["notice"].as_str().unwrap().contains("-403"));
    }

    #[tokio::test]
    async fn video_rejects_invalid_bvid() {
        let res = test_app_with_base("http://127.0.0.1:9".to_string())
            .oneshot(
                Request::builder()
                    .uri("/api/video/not-a-bvid")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::BAD_REQUEST);
    }

    #[tokio::test]
    async fn video_detail_falls_back_to_public_endpoints_and_playurl_validates_host() {
        let mock = Router::new()
            .route(
                "/x/web-interface/view",
                get(|| async { StatusCode::PRECONDITION_FAILED }),
            )
            .route(
                "/x/player/pagelist",
                get(|| async {
                    Json(json!({
                        "code": 0,
                        "message": "OK",
                        "data": [
                            { "cid": 111, "page": 1, "part": "第一讲", "duration": 100 },
                            { "cid": 222, "page": 2, "part": "第二讲", "duration": 200 }
                        ]
                    }))
                }),
            )
            .route(
                "/x/web-interface/archive/desc",
                get(|| async {
                    Json(json!({
                        "code": 0,
                        "message": "OK",
                        "data": "这是视频简介"
                    }))
                }),
            )
            .route(
                "/x/web-interface/wbi/search/type",
                get(|| async {
                    Json(json!({
                        "code": 0,
                        "message": "OK",
                        "data": {
                            "page": 1,
                            "pagesize": 20,
                            "numResults": 1,
                            "numPages": 1,
                            "result": [
                                {
                                    "bvid": "BV1test12345",
                                    "title": "导数入门",
                                    "pic": "//i0.hdslb.com/cover.jpg",
                                    "duration": "5:00",
                                    "mid": 99,
                                    "author": "数学UP",
                                    "play": 12345,
                                    "video_review": 67,
                                    "pubdate": 1797600000,
                                    "typename": "知识"
                                }
                            ]
                        }
                    }))
                }),
            )
            .route(
                "/x/web-interface/card",
                get(|| async {
                    Json(json!({
                        "code": 0,
                        "message": "OK",
                        "data": {
                            "card": {
                                "mid": "99",
                                "name": "数学UP",
                                "face": "https://i0.hdslb.com/face.jpg",
                                "sign": "简介",
                                "fans": 5000,
                                "friend": 10,
                                "level_info": { "current_level": 6 }
                            },
                            "archive_count": 20,
                            "follower": 5000
                        }
                    }))
                }),
            )
            .route(
                "/x/player/playurl",
                get(|| async {
                    Json(json!({
                        "code": 0,
                        "message": "OK",
                        "data": {
                            "quality": 64,
                            "accept_quality": [64, 16],
                            "accept_description": ["高清 720P", "流畅 360P"],
                            "durl": [
                                {
                                    "url": "https://upos-sz-mirrorcosov.bilivideo.com/sample.mp4",
                                    "size": 1024,
                                    "length": 300000
                                }
                            ]
                        }
                    }))
                }),
            );

        let app = test_app_with_base(spawn_mock_upstream(mock).await);

        let detail_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/video/BV1test12345")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(detail_res.status(), StatusCode::OK);
        let detail: Value = serde_json::from_slice(
            &to_bytes(detail_res.into_body(), usize::MAX).await.unwrap(),
        )
        .unwrap();
        assert_eq!(detail["metadata_source"], "public_fallback");
        assert_eq!(detail["title"], "导数入门");
        assert_eq!(detail["desc"], "这是视频简介");
        assert_eq!(detail["pages"].as_array().unwrap().len(), 2);
        assert_eq!(detail["author"]["follower"], 5000);

        let play_res = app
            .oneshot(
                Request::builder()
                    .uri("/api/video/BV1test12345/playurl?cid=111&qn=64")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(play_res.status(), StatusCode::OK);
        let play: Value = serde_json::from_slice(
            &to_bytes(play_res.into_body(), usize::MAX).await.unwrap(),
        )
        .unwrap();
        assert_eq!(play["format"], "mp4");
        assert_eq!(play["current_qn"], 64);
        assert_eq!(
            play["stream_url"],
            "/api/video/stream?bvid=BV1test12345&cid=111&qn=64"
        );
    }

    #[tokio::test]
    async fn playurl_rejects_unlisted_media_host() {
        let mock = Router::new().route(
            "/x/player/playurl",
            get(|| async {
                Json(json!({
                    "code": 0,
                    "message": "OK",
                    "data": {
                        "quality": 64,
                        "durl": [
                            { "url": "https://evil.example.com/x.mp4", "size": 100, "length": 1000 }
                        ]
                    }
                }))
            }),
        );
        let app = test_app_with_base(spawn_mock_upstream(mock).await);
        let res = app
            .oneshot(
                Request::builder()
                    .uri("/api/video/BV1test12345/playurl?cid=111&qn=64")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::BAD_GATEWAY);
    }

    #[tokio::test]
    async fn comments_and_sub_replies_work_and_post_requires_auth() {
        let mock = Router::new()
            .route(
                "/x/web-interface/view",
                get(|| async {
                    Json(json!({
                        "code": 0,
                        "message": "OK",
                        "data": { "bvid": "BV1comm12345", "aid": 77777, "cid": 88888, "title": "测试" }
                    }))
                }),
            )
            .route(
                "/x/v2/reply/main",
                get(|| async {
                    Json(json!({
                        "code": 0,
                        "message": "OK",
                        "data": {
                            "cursor": { "next": 2, "is_end": false, "all_count": 42 },
                            "top_replies": [
                                {
                                    "rpid": 9007199254740993u64,
                                    "mid": 14229967,
                                    "like": 100,
                                    "rcount": 2,
                                    "ctime": 1797800000,
                                    "member": {
                                        "mid": "14229967",
                                        "uname": "置顶UP",
                                        "avatar": "http://i0.hdslb.com/a.jpg",
                                        "level_info": { "current_level": 6 }
                                    },
                                    "content": { "message": "置顶消息" },
                                    "reply_control": { "is_up_top": true, "time_desc": "1小时前" }
                                }
                            ],
                            "replies": [
                                {
                                    "rpid": 123456,
                                    "mid": 55,
                                    "like": 5,
                                    "rcount": 0,
                                    "ctime": 1797810000,
                                    "member": { "mid": "55", "uname": "用户A", "avatar": "https://i0.hdslb.com/b.jpg" },
                                    "content": { "message": "赞！" }
                                }
                            ]
                        }
                    }))
                }),
            )
            .route(
                "/x/v2/reply/reply",
                get(|| async {
                    Json(json!({
                        "code": 0,
                        "message": "OK",
                        "data": {
                            "page": { "num": 1, "size": 10, "count": 2 },
                            "replies": [
                                {
                                    "rpid": 222222,
                                    "mid": 66,
                                    "like": 3,
                                    "rcount": 0,
                                    "ctime": 1797820000,
                                    "member": { "mid": "66", "uname": "回复者", "avatar": "https://i0.hdslb.com/c.jpg" },
                                    "content": { "message": "楼中楼" }
                                }
                            ]
                        }
                    }))
                }),
            );

        let app = test_app_with_base(spawn_mock_upstream(mock).await);

        let res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/video/BV1comm12345/comments?sort=hot&next=0")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let j: Value = serde_json::from_slice(
            &to_bytes(res.into_body(), usize::MAX).await.unwrap(),
        )
        .unwrap();
        assert_eq!(j["can_post"], false);
        assert_eq!(j["total_count"], 42);
        assert_eq!(j["top_comments"][0]["rpid"], "9007199254740993");
        assert_eq!(j["items"][0]["uname"], "用户A");

        let sub = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/video/BV1comm12345/comments/9007199254740993/replies?page=1")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(sub.status(), StatusCode::OK);
        let sj: Value = serde_json::from_slice(
            &to_bytes(sub.into_body(), usize::MAX).await.unwrap(),
        )
        .unwrap();
        assert_eq!(sj["items"][0]["message"], "楼中楼");

        let post = app
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/video/BV1comm12345/comments")
                    .header("content-type", "application/json")
                    .body(Body::from(r#"{"message":"你好"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(post.status(), StatusCode::UNAUTHORIZED);
        let pj: Value = serde_json::from_slice(
            &to_bytes(post.into_body(), usize::MAX).await.unwrap(),
        )
        .unwrap();
        assert_eq!(pj["error"]["code"], "AUTH_REQUIRED");
    }

    #[tokio::test]
    async fn danmaku_endpoint_parses_xml_and_caches() {
        let mock = Router::new().route(
            "/x/v1/dm/list.so",
            get(|| async {
                r#"<?xml version="1.0" encoding="UTF-8"?><i><d p="1.5,1,25,16777215,1797800000,0,abc,101,10">前方高能</d></i>"#
            }),
        );
        let app = test_app_with_base(spawn_mock_upstream(mock).await);

        let r1 = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/video/BV1comm12345/danmaku?cid=88888")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(r1.status(), StatusCode::OK);
        let j1: Value = serde_json::from_slice(
            &to_bytes(r1.into_body(), usize::MAX).await.unwrap(),
        )
        .unwrap();
        assert_eq!(j1["total_count"], 1);
        assert_eq!(j1["items"][0]["text"], "前方高能");
        assert_eq!(j1["cached"], false);

        let r2 = app
            .oneshot(
                Request::builder()
                    .uri("/api/video/BV1comm12345/danmaku?cid=88888")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        let j2: Value = serde_json::from_slice(
            &to_bytes(r2.into_body(), usize::MAX).await.unwrap(),
        )
        .unwrap();
        assert_eq!(j2["cached"], true);
    }
}
