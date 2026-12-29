use std::time::Duration;

use axum::body::Body;
use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::{Deserialize, Serialize};

use crate::error::AppError;
use crate::models::feed::{normalize_https_url, BiliEnvelope, RawVideoItem, VideoSummary};
use crate::models::search::{RawSearchVideo, SearchApiData};
use crate::models::up::CardData;
use crate::models::video::{
    build_mpd_xml, is_allowed_media_host, quality_label, DashTrack, PlayurlResponse, QualityOption,
    RawDashStream, RawPageItem, RawPlayurlData, RawViewData, VideoAuthor, VideoDetailResponse,
    VideoPage, VideoStats,
};
use crate::state::AppState;

const VIEW_ENDPOINT: &str = "/x/web-interface/view";
const PAGELIST_ENDPOINT: &str = "/x/player/pagelist";
const DESC_ENDPOINT: &str = "/x/web-interface/archive/desc";
const SEARCH_ENDPOINT: &str = "/x/web-interface/wbi/search/type";
const CARD_ENDPOINT: &str = "/x/web-interface/card";
const RELATED_ENDPOINT: &str = "/x/web-interface/archive/related";
const PLAYURL_ENDPOINT: &str = "/x/player/playurl";

const MEDIA_CACHE_TTL: Duration = Duration::from_secs(600);

fn is_valid_bvid(bvid: &str) -> bool {
    bvid.len() == 12
        && bvid.starts_with("BV")
        && bvid[2..].bytes().all(|b| b.is_ascii_alphanumeric())
}

#[derive(Debug, Deserialize)]
pub struct PlayurlQuery {
    pub cid: u64,
    #[serde(default)]
    pub qn: Option<u32>,
    #[serde(default)]
    pub mode: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct StreamQuery {
    pub bvid: String,
    pub cid: u64,
    #[serde(default)]
    pub qn: Option<u32>,
}

#[derive(Debug, Deserialize)]
pub struct MpdQuery {
    pub bvid: String,
    pub cid: u64,
    #[serde(default)]
    pub qn: Option<u32>,
}

#[derive(Debug, Deserialize)]
pub struct DashStreamQuery {
    pub bvid: String,
    pub cid: u64,
    pub kind: String,
    pub id: u32,
    #[serde(default)]
    pub qn: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct CachedMediaTarget {
    url: String,
    size_bytes: u64,
    duration_ms: u64,
    actual_qn: u32,
    qualities: Vec<QualityOption>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct CachedDashTarget {
    duration_secs: u64,
    actual_qn: u32,
    qualities: Vec<QualityOption>,
    video_tracks: Vec<DashTrack>,
    audio_tracks: Vec<DashTrack>,
}

pub async fn get_video_detail(
    State(state): State<AppState>,
    Path(bvid): Path<String>,
) -> Result<Json<VideoDetailResponse>, AppError> {
    let bvid = bvid.trim().to_string();
    if !is_valid_bvid(&bvid) {
        return Err(AppError::BadRequest(format!("无效的 BV 号格式: {bvid}")));
    }

    let cache_key = format!("video:detail:{bvid}");
    if let Some(cached_val) = state.cache.get(&cache_key).await {
        if let Ok(mut cached) = serde_json::from_value::<VideoDetailResponse>(cached_val) {
            cached.cached = true;
            return Ok(Json(cached));
        }
    }

    // Try primary official detail endpoint first.
    let view_attempt: Result<BiliEnvelope<RawViewData>, AppError> = state
        .client
        .get_json(VIEW_ENDPOINT, &[("bvid", &bvid)])
        .await;

    let response = match view_attempt {
        Ok(env) if env.code == 0 => {
            let v = env.data.ok_or_else(|| AppError::UpstreamError {
                status: Some(200),
                message: "视频详情接口返回空 data 字段".to_string(),
            })?;
            build_detail_from_view(v)
        }
        view_err => {
            let reason = match view_err {
                Ok(env) => format!("code={}（{}）", env.code, env.message),
                Err(AppError::UpstreamError {
                    status: Some(code), ..
                }) => format!("HTTP {code}"),
                Err(err) => err.to_string(),
            };
            build_detail_from_public_fallback(&state, &bvid, &reason).await?
        }
    };

    if let Ok(val) = serde_json::to_value(&response) {
        state.cache.set(cache_key, val).await;
    }

    Ok(Json(response))
}

fn build_detail_from_view(v: RawViewData) -> VideoDetailResponse {
    let owner = v.owner.unwrap_or(crate::models::video::RawViewOwner {
        mid: 0,
        name: String::new(),
        face: String::new(),
    });
    let stat = v.stat.unwrap_or(crate::models::video::RawViewStat {
        view: 0,
        danmaku: 0,
        reply: None,
        favorite: None,
        coin: None,
        share: None,
        like: None,
    });
    let pages: Vec<VideoPage> = v
        .pages
        .unwrap_or_default()
        .into_iter()
        .map(RawPageItem::into_page)
        .collect();
    let cid = if v.cid > 0 {
        v.cid
    } else {
        pages.first().map(|p| p.cid).unwrap_or(0)
    };

    VideoDetailResponse {
        bvid: v.bvid,
        aid: if v.aid > 0 { Some(v.aid) } else { None },
        cid,
        title: v.title.trim().to_string(),
        cover: normalize_https_url(&v.pic),
        desc: v.desc.trim().to_string(),
        category_name: v.tname.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()),
        published_at: v.pubdate,
        duration_secs: v.duration,
        author: VideoAuthor {
            mid: owner.mid,
            name: owner.name.trim().to_string(),
            face: normalize_https_url(&owner.face),
            sign: None,
            follower: None,
            level: None,
            official_title: None,
        },
        stat: VideoStats {
            view: stat.view,
            danmaku: stat.danmaku,
            reply: stat.reply,
            favorite: stat.favorite,
            coin: stat.coin,
            share: stat.share,
            like: stat.like,
        },
        pages,
        metadata_source: VIEW_ENDPOINT.to_string(),
        notice: None,
        cached: false,
    }
}

/// Assembles genuine video metadata from official anonymous endpoints when `/x/web-interface/view` is restricted.
async fn build_detail_from_public_fallback(
    state: &AppState,
    bvid: &str,
    view_reason: &str,
) -> Result<VideoDetailResponse, AppError> {
    let pagelist_env: BiliEnvelope<Vec<RawPageItem>> = state
        .client
        .get_json(PAGELIST_ENDPOINT, &[("bvid", bvid)])
        .await?;
    if pagelist_env.code != 0 {
        return Err(AppError::UpstreamError {
            status: Some(200),
            message: format!(
                "主详情接口受限（{view_reason}），且分 P 接口返回错误 code={}: {}",
                pagelist_env.code, pagelist_env.message
            ),
        });
    }
    let pages: Vec<VideoPage> = pagelist_env
        .data
        .unwrap_or_default()
        .into_iter()
        .map(RawPageItem::into_page)
        .collect();
    if pages.is_empty() {
        return Err(AppError::UpstreamError {
            status: Some(200),
            message: format!("未找到视频 {bvid} 的分 P 信息"),
        });
    }

    let first_page = &pages[0];
    let total_duration: u64 = pages.iter().map(|p| p.duration_secs).sum();

    // Bind query slices locally so they outlive the concurrent futures.
    let desc_query = [("bvid", bvid)];
    let search_query = [("search_type", "video"), ("keyword", bvid), ("page", "1")];
    let desc_fut = state
        .client
        .get_json::<BiliEnvelope<String>>(DESC_ENDPOINT, &desc_query);
    let search_fut = state
        .client
        .get_json::<BiliEnvelope<SearchApiData>>(SEARCH_ENDPOINT, &search_query);
    let (desc_res, search_res) = tokio::join!(desc_fut, search_fut);

    let desc_from_api = desc_res
        .ok()
        .filter(|e| e.code == 0)
        .and_then(|e| e.data)
        .map(|s| s.trim().to_string())
        .unwrap_or_default();

    let hit_video = search_res
        .ok()
        .filter(|e| e.code == 0)
        .and_then(|e| e.data)
        .and_then(|d| d.result)
        .and_then(|list| {
            list.into_iter().find_map(|val| {
                let raw = serde_json::from_value::<RawSearchVideo>(val).ok()?;
                if raw.bvid.eq_ignore_ascii_case(bvid) {
                    Some(raw)
                } else {
                    None
                }
            })
        });

    let hit_aid = hit_video.as_ref().and_then(|h| h.aid).filter(|&a| a > 0);

    let (title, cover, published_at, category_name, desc, stat, author_mid, author_name, author_face) =
        if let Some(hit) = hit_video {
            let summary = hit.into_summary();
            if let Some(s) = summary {
                (
                    s.title,
                    s.cover,
                    s.published_at,
                    s.category_name,
                    desc_from_api,
                    VideoStats {
                        view: s.view_count,
                        danmaku: s.danmaku_count,
                        reply: None,
                        favorite: None,
                        coin: None,
                        share: None,
                        like: s.like_count,
                    },
                    s.author_mid,
                    s.author_name,
                    s.author_face.unwrap_or_default(),
                )
            } else {
                (
                    first_page.part.clone(),
                    first_page.first_frame.clone().unwrap_or_default(),
                    0,
                    None,
                    desc_from_api,
                    VideoStats {
                        view: 0,
                        danmaku: 0,
                        reply: None,
                        favorite: None,
                        coin: None,
                        share: None,
                        like: None,
                    },
                    0,
                    String::new(),
                    String::new(),
                )
            }
        } else {
            (
                first_page.part.clone(),
                first_page.first_frame.clone().unwrap_or_default(),
                0,
                None,
                desc_from_api,
                VideoStats {
                    view: 0,
                    danmaku: 0,
                    reply: None,
                    favorite: None,
                    coin: None,
                    share: None,
                    like: None,
                },
                0,
                String::new(),
                String::new(),
            )
        };

    // Enrich UP author info via public card endpoint if mid was resolved.
    let mut author = VideoAuthor {
        mid: author_mid,
        name: author_name,
        face: author_face,
        sign: None,
        follower: None,
        level: None,
        official_title: None,
    };

    if author_mid > 0 {
        let mid_str = author_mid.to_string();
        if let Ok(card_env) = state
            .client
            .get_json::<BiliEnvelope<CardData>>(CARD_ENDPOINT, &[("mid", &mid_str)])
            .await
        {
            if card_env.code == 0 {
                if let Some(card_data) = card_env.data {
                    let profile = card_data.into_response(author_mid, CARD_ENDPOINT);
                    author.name = profile.name;
                    author.face = profile.face;
                    author.sign = (!profile.sign.is_empty()).then_some(profile.sign);
                    author.follower = Some(profile.follower);
                    author.level = Some(profile.level);
                    author.official_title = profile.official_title;
                }
            }
        }
    }

    Ok(VideoDetailResponse {
        bvid: bvid.to_string(),
        aid: hit_aid,
        cid: first_page.cid,
        title,
        cover,
        desc,
        category_name,
        published_at,
        duration_secs: total_duration,
        author,
        stat,
        pages,
        metadata_source: "public_fallback".to_string(),
        notice: Some(format!(
            "主详情接口 {VIEW_ENDPOINT} 返回 {view_reason}，当前已通过官方公开接口 pagelist / archive/desc / search / card 汇总真实数据（点赞/投币/收藏计数可能不完整）。"
        )),
        cached: false,
    })
}

pub async fn get_related_videos(
    State(state): State<AppState>,
    Path(bvid): Path<String>,
) -> Result<Json<Vec<VideoSummary>>, AppError> {
    let bvid = bvid.trim().to_string();
    if !is_valid_bvid(&bvid) {
        return Err(AppError::BadRequest(format!("无效的 BV 号格式: {bvid}")));
    }

    let cache_key = format!("video:related:{bvid}");
    if let Some(cached_val) = state.cache.get(&cache_key).await {
        if let Ok(items) = serde_json::from_value::<Vec<VideoSummary>>(cached_val) {
            return Ok(Json(items));
        }
    }

    let env: BiliEnvelope<Vec<RawVideoItem>> = state
        .client
        .get_json(RELATED_ENDPOINT, &[("bvid", &bvid)])
        .await?;
    if env.code != 0 {
        return Err(AppError::UpstreamError {
            status: Some(200),
            message: format!(
                "相关推荐接口返回错误 code={}: {}",
                env.code, env.message
            ),
        });
    }

    let items: Vec<VideoSummary> = env
        .data
        .unwrap_or_default()
        .into_iter()
        .filter_map(|raw| raw.into_summary(false))
        .take(20)
        .collect();

    if let Ok(val) = serde_json::to_value(&items) {
        state.cache.set(cache_key, val).await;
    }

    Ok(Json(items))
}

async fn resolve_media_target(
    state: &AppState,
    bvid: &str,
    cid: u64,
    requested_qn: u32,
) -> Result<(CachedMediaTarget, bool), AppError> {
    let cache_key = format!("video:media:{bvid}:{cid}:{requested_qn}");
    if let Some(cached_val) = state.cache.get(&cache_key).await {
        if let Ok(target) = serde_json::from_value::<CachedMediaTarget>(cached_val) {
            return Ok((target, true));
        }
    }

    let cid_str = cid.to_string();
    let qn_str = requested_qn.to_string();
    let env: BiliEnvelope<RawPlayurlData> = state
        .client
        .get_json(
            PLAYURL_ENDPOINT,
            &[
                ("bvid", bvid),
                ("cid", &cid_str),
                ("qn", &qn_str),
                ("fnval", "1"),
                ("platform", "html5"),
            ],
        )
        .await?;

    if env.code != 0 {
        let hint = match env.code {
            -404 => "（视频不存在或无播放权限）",
            -10403 => "（受地区或会员权限限制）",
            _ => "",
        };
        return Err(AppError::UpstreamError {
            status: Some(200),
            message: format!(
                "播放地址接口返回错误 code={}: {}{hint}",
                env.code, env.message
            ),
        });
    }

    let data = env.data.ok_or_else(|| AppError::UpstreamError {
        status: Some(200),
        message: "播放地址接口返回空 data 字段".to_string(),
    })?;

    let durl = data
        .durl
        .and_then(|mut list| list.drain(..).next())
        .ok_or_else(|| AppError::UpstreamError {
            status: Some(200),
            message: "未获取到可播放的 MP4 视频流地址".to_string(),
        })?;

    // Prefer primary URL; fall back to backup URL if needed.
    let candidate = std::iter::once(durl.url)
        .chain(durl.backup_url.unwrap_or_default())
        .find(|u| is_allowed_media_host(u))
        .ok_or_else(|| AppError::UpstreamError {
            status: Some(200),
            message: "上游返回的播放域名不在允许的安全白名单中".to_string(),
        })?;

    let accept_q = data.accept_quality.unwrap_or_default();
    let accept_desc = data.accept_description.unwrap_or_default();
    let qualities: Vec<QualityOption> = accept_q
        .into_iter()
        .enumerate()
        .map(|(idx, qn)| {
            let label = accept_desc
                .get(idx)
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| quality_label(qn).to_string());
            QualityOption { qn, label }
        })
        .collect();

    let target = CachedMediaTarget {
        url: candidate,
        size_bytes: durl.size,
        duration_ms: durl.length,
        actual_qn: data.quality,
        qualities,
    };

    if let Ok(val) = serde_json::to_value(&target) {
        state
            .cache
            .set_with_ttl(cache_key, val, MEDIA_CACHE_TTL)
            .await;
    }

    Ok((target, false))
}

fn codec_priority(codecs: &str) -> u8 {
    let lower = codecs.to_ascii_lowercase();
    if lower.starts_with("avc1") {
        3
    } else if lower.starts_with("hvc1") || lower.starts_with("hev1") {
        2
    } else if lower.starts_with("av01") {
        1
    } else {
        0
    }
}

fn pick_allowed_dash_url(stream: &RawDashStream) -> Option<String> {
    std::iter::once(stream.base_url.clone())
        .chain(stream.backup_url.clone().unwrap_or_default())
        .find(|u| is_allowed_media_host(u))
}

fn normalize_dash_tracks(raw_list: Vec<RawDashStream>, is_video: bool) -> Vec<DashTrack> {
    use std::collections::HashMap;
    let mut best_by_id: HashMap<u32, DashTrack> = HashMap::new();

    for raw in raw_list {
        let Some(url) = pick_allowed_dash_url(&raw) else {
            continue;
        };
        let (initialization, index_range) = match raw.segment_base {
            Some(sb) => (sb.initialization, sb.index_range),
            None => (String::new(), String::new()),
        };
        let candidate = DashTrack {
            id: raw.id,
            url,
            bandwidth: raw.bandwidth,
            mime_type: if raw.mime_type.is_empty() {
                if is_video { "video/mp4" } else { "audio/mp4" }.to_string()
            } else {
                raw.mime_type
            },
            codecs: raw.codecs,
            width: raw.width.unwrap_or(0),
            height: raw.height.unwrap_or(0),
            frame_rate: raw.frame_rate.unwrap_or_default(),
            initialization,
            index_range,
        };

        let replace = match best_by_id.get(&candidate.id) {
            None => true,
            Some(existing) => {
                if is_video {
                    let cp_new = codec_priority(&candidate.codecs);
                    let cp_old = codec_priority(&existing.codecs);
                    cp_new > cp_old || (cp_new == cp_old && candidate.bandwidth > existing.bandwidth)
                } else {
                    candidate.bandwidth > existing.bandwidth
                }
            }
        };
        if replace {
            best_by_id.insert(candidate.id, candidate);
        }
    }

    let mut tracks: Vec<DashTrack> = best_by_id.into_values().collect();
    if is_video {
        tracks.sort_by_key(|t| std::cmp::Reverse((t.id, t.bandwidth)));
    } else {
        tracks.sort_by_key(|t| std::cmp::Reverse(t.bandwidth));
    }
    tracks
}

async fn resolve_dash_target(
    state: &AppState,
    bvid: &str,
    cid: u64,
    requested_qn: u32,
) -> Result<(CachedDashTarget, bool), AppError> {
    let cache_key = format!("video:dash:{bvid}:{cid}:{requested_qn}");
    if let Some(cached_val) = state.cache.get(&cache_key).await {
        if let Ok(target) = serde_json::from_value::<CachedDashTarget>(cached_val) {
            return Ok((target, true));
        }
    }

    let cid_str = cid.to_string();
    let qn_str = requested_qn.to_string();
    let env: BiliEnvelope<RawPlayurlData> = state
        .client
        .get_json(
            PLAYURL_ENDPOINT,
            &[
                ("bvid", bvid),
                ("cid", &cid_str),
                ("qn", &qn_str),
                ("fnval", "4048"),
                ("fourk", "1"),
            ],
        )
        .await?;

    if env.code != 0 {
        let hint = match env.code {
            -404 => "（视频不存在或无播放权限）",
            -10403 => "（受地区或会员权限限制）",
            _ => "",
        };
        return Err(AppError::UpstreamError {
            status: Some(200),
            message: format!(
                "DASH 播放地址接口返回错误 code={}: {}{hint}",
                env.code, env.message
            ),
        });
    }

    let data = env.data.ok_or_else(|| AppError::UpstreamError {
        status: Some(200),
        message: "DASH 播放地址接口返回空 data 字段".to_string(),
    })?;

    let dash = data.dash.ok_or_else(|| AppError::UpstreamError {
        status: Some(200),
        message: "上游未返回 DASH 音视频流".to_string(),
    })?;

    let video_tracks = normalize_dash_tracks(dash.video.unwrap_or_default(), true);
    let audio_tracks = normalize_dash_tracks(dash.audio.unwrap_or_default(), false);
    if video_tracks.is_empty() {
        return Err(AppError::UpstreamError {
            status: Some(200),
            message: "未获取到白名单内可用的 DASH 视频轨道".to_string(),
        });
    }

    let actual_qn = if video_tracks.iter().any(|t| t.id == requested_qn) {
        requested_qn
    } else {
        video_tracks[0].id
    };

    let qualities: Vec<QualityOption> = video_tracks
        .iter()
        .map(|t| QualityOption {
            qn: t.id,
            label: quality_label(t.id).to_string(),
        })
        .collect();

    let target = CachedDashTarget {
        duration_secs: dash.duration.max(1),
        actual_qn,
        qualities,
        video_tracks,
        audio_tracks,
    };

    if let Ok(val) = serde_json::to_value(&target) {
        state
            .cache
            .set_with_ttl(cache_key, val, MEDIA_CACHE_TTL)
            .await;
    }

    Ok((target, false))
}

fn build_dash_response(
    bvid: String,
    cid: u64,
    target: CachedDashTarget,
    cached: bool,
    cookie_configured: bool,
) -> PlayurlResponse {
    let mpd_url = format!(
        "/api/video/mpd?bvid={}&cid={}&qn={}",
        bvid, cid, target.actual_qn
    );
    let codecs = target
        .video_tracks
        .iter()
        .find(|t| t.id == target.actual_qn)
        .or_else(|| target.video_tracks.first())
        .map(|t| t.codecs.clone());
    let note = if !cookie_configured && target.actual_qn < 80 {
        Some("当前为匿名模式，官方接口限制 1080P+ 需本人账号授权（在服务端配置 BILIBILI_COOKIE 后即可播放 1080P/4K DASH）。".to_string())
    } else {
        None
    };

    PlayurlResponse {
        bvid,
        cid,
        format: "dash".to_string(),
        current_qn: target.actual_qn,
        qualities: target.qualities,
        stream_url: mpd_url.clone(),
        mpd_url: Some(mpd_url),
        dash_available: true,
        codecs,
        note,
        duration_ms: target.duration_secs * 1000,
        size_bytes: 0,
        source_endpoint: format!("{PLAYURL_ENDPOINT}?fnval=4048"),
        cached,
    }
}

pub async fn get_playurl(
    State(state): State<AppState>,
    Path(bvid): Path<String>,
    Query(query): Query<PlayurlQuery>,
) -> Result<Json<PlayurlResponse>, AppError> {
    let bvid = bvid.trim().to_string();
    if !is_valid_bvid(&bvid) {
        return Err(AppError::BadRequest(format!("无效的 BV 号格式: {bvid}")));
    }
    if query.cid == 0 {
        return Err(AppError::BadRequest("无效的分 P cid".to_string()));
    }
    let requested_qn = query.qn.unwrap_or(80);
    let mode = query
        .mode
        .as_deref()
        .unwrap_or("auto")
        .trim()
        .to_ascii_lowercase();
    let cookie_configured = state.cookies.is_configured().await;

    if mode == "dash" {
        let (dash, cached) = resolve_dash_target(&state, &bvid, query.cid, requested_qn).await?;
        return Ok(Json(build_dash_response(
            bvid,
            query.cid,
            dash,
            cached,
            cookie_configured,
        )));
    }

    if mode == "mp4" {
        let (target, cached) = resolve_media_target(&state, &bvid, query.cid, requested_qn).await?;
        let stream_url = format!(
            "/api/video/stream?bvid={}&cid={}&qn={}",
            bvid, query.cid, target.actual_qn
        );
        return Ok(Json(PlayurlResponse {
            bvid,
            cid: query.cid,
            format: "mp4".to_string(),
            current_qn: target.actual_qn,
            qualities: target.qualities,
            stream_url,
            mpd_url: None,
            dash_available: true,
            codecs: Some("avc1 / mp4".to_string()),
            note: Some("当前使用 HTML5 MP4 协议；可随时切换至 DASH (dash.js) 播放。".to_string()),
            duration_ms: target.duration_ms,
            size_bytes: target.size_bytes,
            source_endpoint: PLAYURL_ENDPOINT.to_string(),
            cached,
        }));
    }

    // Smart auto mode: prefer DASH when authorized or when DASH matches/beats MP4 quality.
    // Anonymously, Bilibili HTML5 MP4 often yields 720P while DASH yields 480P, so avoid accidental downgrade.
    let dash_res = resolve_dash_target(&state, &bvid, query.cid, requested_qn).await;
    if cookie_configured {
        if let Ok((dash, cached)) = dash_res {
            return Ok(Json(build_dash_response(
                bvid,
                query.cid,
                dash,
                cached,
                cookie_configured,
            )));
        }
    }

    let mp4_res = resolve_media_target(&state, &bvid, query.cid, requested_qn).await;
    match (mp4_res, dash_res) {
        (Ok((mp4, mp4_cached)), Ok((dash, dash_cached))) => {
            if dash.actual_qn >= mp4.actual_qn || dash.actual_qn >= 80 {
                Ok(Json(build_dash_response(
                    bvid,
                    query.cid,
                    dash,
                    dash_cached,
                    cookie_configured,
                )))
            } else {
                let stream_url = format!(
                    "/api/video/stream?bvid={}&cid={}&qn={}",
                    bvid, query.cid, mp4.actual_qn
                );
                Ok(Json(PlayurlResponse {
                    bvid,
                    cid: query.cid,
                    format: "mp4".to_string(),
                    current_qn: mp4.actual_qn,
                    qualities: mp4.qualities,
                    stream_url,
                    mpd_url: None,
                    dash_available: true,
                    codecs: Some("avc1 / mp4".to_string()),
                    note: Some(
                        "匿名状态下自动选用 720P MP4；如需 1080P+ DASH 需配置本人账号 Cookie，或手动切换至 dash.js 模式。"
                            .to_string(),
                    ),
                    duration_ms: mp4.duration_ms,
                    size_bytes: mp4.size_bytes,
                    source_endpoint: PLAYURL_ENDPOINT.to_string(),
                    cached: mp4_cached,
                }))
            }
        }
        (Err(_), Ok((dash, dash_cached))) => Ok(Json(build_dash_response(
            bvid,
            query.cid,
            dash,
            dash_cached,
            cookie_configured,
        ))),
        (Ok((mp4, mp4_cached)), Err(_)) => {
            let stream_url = format!(
                "/api/video/stream?bvid={}&cid={}&qn={}",
                bvid, query.cid, mp4.actual_qn
            );
            Ok(Json(PlayurlResponse {
                bvid,
                cid: query.cid,
                format: "mp4".to_string(),
                current_qn: mp4.actual_qn,
                qualities: mp4.qualities,
                stream_url,
                mpd_url: None,
                dash_available: false,
                codecs: Some("avc1 / mp4".to_string()),
                note: None,
                duration_ms: mp4.duration_ms,
                size_bytes: mp4.size_bytes,
                source_endpoint: PLAYURL_ENDPOINT.to_string(),
                cached: mp4_cached,
            }))
        }
        (Err(e), Err(_)) => Err(e),
    }
}

pub async fn get_dash_mpd(
    State(state): State<AppState>,
    Query(query): Query<MpdQuery>,
) -> Result<Response, AppError> {
    let bvid = query.bvid.trim().to_string();
    if !is_valid_bvid(&bvid) {
        return Err(AppError::BadRequest(format!("无效的 BV 号格式: {bvid}")));
    }
    if query.cid == 0 {
        return Err(AppError::BadRequest("无效的分 P cid".to_string()));
    }
    let requested_qn = query.qn.unwrap_or(80);
    let (target, _) = resolve_dash_target(&state, &bvid, query.cid, requested_qn).await?;

    let video_subset: Vec<DashTrack> = target
        .video_tracks
        .iter()
        .filter(|t| t.id == target.actual_qn)
        .cloned()
        .collect();
    let selected_videos = if video_subset.is_empty() {
        vec![target.video_tracks[0].clone()]
    } else {
        video_subset
    };
    let selected_audios: Vec<DashTrack> = target.audio_tracks.iter().take(1).cloned().collect();

    let xml = build_mpd_xml(
        &bvid,
        query.cid,
        target.duration_secs,
        &selected_videos,
        &selected_audios,
        target.actual_qn,
    );

    let mut headers = HeaderMap::new();
    headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/dash+xml; charset=utf-8"),
    );
    headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, max-age=120"),
    );
    Ok((StatusCode::OK, headers, xml).into_response())
}

async fn stream_upstream_media(
    state: &AppState,
    url: &str,
    headers: &HeaderMap,
) -> Result<Response, AppError> {
    if !is_allowed_media_host(url) {
        return Err(AppError::BadRequest("拒绝代理非允许的视频流域名".to_string()));
    }

    let range_header = headers.get(header::RANGE).and_then(|v| v.to_str().ok());
    let upstream = state.client.get_media_stream(url, range_header).await?;

    let status = StatusCode::from_u16(upstream.status().as_u16())
        .unwrap_or(StatusCode::BAD_GATEWAY);

    if !status.is_success() && status != StatusCode::PARTIAL_CONTENT {
        return Err(AppError::UpstreamError {
            status: Some(status.as_u16()),
            message: format!("视频流 CDN 返回 HTTP {}", status.as_u16()),
        });
    }

    let mut resp_headers = HeaderMap::new();
    resp_headers.insert(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"));
    resp_headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, max-age=300"),
    );
    for key in [
        header::CONTENT_TYPE,
        header::CONTENT_LENGTH,
        header::CONTENT_RANGE,
    ] {
        if let Some(val) = upstream.headers().get(&key) {
            resp_headers.insert(key, val.clone());
        }
    }

    let body = Body::from_stream(upstream.bytes_stream());
    Ok((status, resp_headers, body).into_response())
}

pub async fn stream_video(
    State(state): State<AppState>,
    Query(query): Query<StreamQuery>,
    headers: HeaderMap,
) -> Result<Response, AppError> {
    let bvid = query.bvid.trim().to_string();
    if !is_valid_bvid(&bvid) {
        return Err(AppError::BadRequest(format!("无效的 BV 号格式: {bvid}")));
    }
    if query.cid == 0 {
        return Err(AppError::BadRequest("无效的分 P cid".to_string()));
    }
    let requested_qn = query.qn.unwrap_or(64);
    let (target, _) = resolve_media_target(&state, &bvid, query.cid, requested_qn).await?;
    stream_upstream_media(&state, &target.url, &headers).await
}

pub async fn stream_dash_track(
    State(state): State<AppState>,
    Query(query): Query<DashStreamQuery>,
    headers: HeaderMap,
) -> Result<Response, AppError> {
    let bvid = query.bvid.trim().to_string();
    if !is_valid_bvid(&bvid) {
        return Err(AppError::BadRequest(format!("无效的 BV 号格式: {bvid}")));
    }
    if query.cid == 0 {
        return Err(AppError::BadRequest("无效的分 P cid".to_string()));
    }
    let requested_qn = query.qn.unwrap_or(80);
    let (target, _) = resolve_dash_target(&state, &bvid, query.cid, requested_qn).await?;

    let track_url = match query.kind.as_str() {
        "video" => target
            .video_tracks
            .iter()
            .find(|t| t.id == query.id)
            .map(|t| t.url.as_str()),
        "audio" => target
            .audio_tracks
            .iter()
            .find(|t| t.id == query.id)
            .map(|t| t.url.as_str()),
        _ => return Err(AppError::BadRequest("无效的轨道类型 kind".to_string())),
    }
    .ok_or_else(|| AppError::BadRequest("未找到指定的 DASH 轨道".to_string()))?;

    stream_upstream_media(&state, track_url, &headers).await
}
