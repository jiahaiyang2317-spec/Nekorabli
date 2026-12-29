use std::collections::HashSet;

use axum::extract::{Path, Query, State};
use axum::Json;
use serde::Deserialize;

use crate::error::AppError;
use crate::models::feed::{normalize_https_url, BiliEnvelope, VideoSummary};
use crate::models::search::parse_duration_str;
use crate::models::up::{
    CardData, SeasonsSeriesData, SpaceArcData, UpProfileResponse, UpVideosResponse,
};
use crate::state::AppState;

const CARD_ENDPOINT: &str = "/x/web-interface/card";
const SPACE_ARC_ENDPOINT: &str = "/x/space/wbi/arc/search";
const SEASONS_ENDPOINT: &str = "/x/polymer/web-space/home/seasons_series";
const DEFAULT_PAGE_SIZE: u32 = 20;
const MAX_PAGE_SIZE: u32 = 30;
const MAX_PAGE: u32 = 20;

#[derive(Debug, Deserialize)]
pub struct UpVideosQuery {
    #[serde(default)]
    pub order: Option<String>,
    #[serde(default)]
    pub page: Option<u32>,
    #[serde(default)]
    pub page_size: Option<u32>,
}

pub async fn get_up_profile(
    State(state): State<AppState>,
    Path(mid): Path<u64>,
) -> Result<Json<UpProfileResponse>, AppError> {
    if mid == 0 {
        return Err(AppError::BadRequest("无效的 UP 主 UID".to_string()));
    }
    let profile = fetch_profile_cached(&state, mid).await?;
    Ok(Json(profile))
}

async fn fetch_profile_cached(state: &AppState, mid: u64) -> Result<UpProfileResponse, AppError> {
    let cache_key = format!("up:profile:{mid}");
    if let Some(cached_val) = state.cache.get(&cache_key).await {
        if let Ok(mut cached_resp) = serde_json::from_value::<UpProfileResponse>(cached_val) {
            cached_resp.cached = true;
            return Ok(cached_resp);
        }
    }

    let mid_str = mid.to_string();
    let envelope: BiliEnvelope<CardData> = state
        .client
        .get_json(CARD_ENDPOINT, &[("mid", &mid_str)])
        .await?;

    if envelope.code != 0 {
        return Err(AppError::UpstreamError {
            status: Some(200),
            message: format!(
                "Bilibili 用户资料接口返回错误 code={}: {}",
                envelope.code, envelope.message
            ),
        });
    }

    let data = envelope.data.ok_or_else(|| AppError::UpstreamError {
        status: Some(200),
        message: "Bilibili 用户资料接口返回空 data 字段".to_string(),
    })?;

    let profile = data.into_response(mid, CARD_ENDPOINT);
    if let Ok(val) = serde_json::to_value(&profile) {
        state.cache.set(cache_key, val).await;
    }
    Ok(profile)
}

pub async fn get_up_videos(
    State(state): State<AppState>,
    Path(mid): Path<u64>,
    Query(query): Query<UpVideosQuery>,
) -> Result<Json<UpVideosResponse>, AppError> {
    if mid == 0 {
        return Err(AppError::BadRequest("无效的 UP 主 UID".to_string()));
    }
    let order = match query.order.as_deref().unwrap_or("pubdate") {
        "pubdate" | "click" | "stow" => query.order.as_deref().unwrap_or("pubdate").to_string(),
        _ => "pubdate".to_string(),
    };
    let page = query.page.unwrap_or(1).clamp(1, MAX_PAGE);
    let page_size = query
        .page_size
        .unwrap_or(DEFAULT_PAGE_SIZE)
        .clamp(1, MAX_PAGE_SIZE);

    let cache_key = format!("up:videos:{mid}:{order}:p{page}:ps{page_size}");
    if let Some(cached_val) = state.cache.get(&cache_key).await {
        if let Ok(mut cached_resp) = serde_json::from_value::<UpVideosResponse>(cached_val) {
            cached_resp.cached = true;
            return Ok(Json(cached_resp));
        }
    }

    // Attempt full uploads endpoint first (works when authorized cookie / eligible access exists).
    let mid_str = mid.to_string();
    let pn_str = page.to_string();
    let ps_str = page_size.to_string();
    let arc_attempt: Result<BiliEnvelope<SpaceArcData>, AppError> = state
        .client
        .get_json(
            SPACE_ARC_ENDPOINT,
            &[
                ("mid", &mid_str),
                ("pn", &pn_str),
                ("ps", &ps_str),
                ("order", &order),
            ],
        )
        .await;

    let response = match arc_attempt {
        Ok(env) if env.code == 0 => {
            let data = env.data.ok_or_else(|| AppError::UpstreamError {
                status: Some(200),
                message: "Bilibili 投稿接口返回空 data 字段".to_string(),
            })?;
            let total = data.page.map(|p| p.count).unwrap_or(0);
            let items: Vec<VideoSummary> = data
                .list
                .and_then(|l| l.vlist)
                .unwrap_or_default()
                .into_iter()
                .filter_map(|v| {
                    let bvid = v.bvid.trim().to_string();
                    let title = v.title.trim().to_string();
                    if bvid.is_empty() || title.is_empty() {
                        return None;
                    }
                    Some(VideoSummary {
                        bvid,
                        title,
                        cover: normalize_https_url(&v.pic),
                        duration_secs: v.length.as_deref().map(parse_duration_str).unwrap_or(0),
                        author_mid: if v.mid > 0 { v.mid } else { mid },
                        author_name: v.author.trim().to_string(),
                        author_face: None,
                        view_count: v.play.unwrap_or(0),
                        danmaku_count: v.video_review.unwrap_or(0),
                        like_count: None,
                        published_at: v.created.unwrap_or(0),
                        reason: None,
                        category_name: None,
                    })
                })
                .collect();

            let has_more = (page * page_size) as u64 <= total && !items.is_empty();
            UpVideosResponse {
                mid,
                items,
                order,
                page,
                page_size,
                has_more,
                total: Some(total),
                source: "space_arc_search".to_string(),
                source_endpoint: SPACE_ARC_ENDPOINT.to_string(),
                is_partial: false,
                notice: None,
                cached: false,
            }
        }
        arc_err => {
            let reason = match arc_err {
                Ok(env) => format!("code={}（{}）", env.code, env.message),
                Err(AppError::UpstreamError {
                    status: Some(code), ..
                }) => format!("HTTP {code}"),
                Err(err) => err.to_string(),
            };
            fetch_public_collections_fallback(&state, mid, &order, page, page_size, &reason).await?
        }
    };

    if let Ok(val) = serde_json::to_value(&response) {
        state.cache.set(cache_key, val).await;
    }
    Ok(Json(response))
}

/// Transparently falls back to official public seasons/series endpoint when full uploads require auth.
async fn fetch_public_collections_fallback(
    state: &AppState,
    mid: u64,
    order: &str,
    page: u32,
    page_size: u32,
    arc_reason: &str,
) -> Result<UpVideosResponse, AppError> {
    let profile_opt = fetch_profile_cached(state, mid).await.ok();
    let author_name = profile_opt
        .as_ref()
        .map(|p| p.name.as_str())
        .unwrap_or("");
    let author_face = profile_opt.as_ref().map(|p| p.face.as_str());

    let mid_str = mid.to_string();
    let envelope: BiliEnvelope<SeasonsSeriesData> = state
        .client
        .get_json(
            SEASONS_ENDPOINT,
            &[("mid", &mid_str), ("page_num", "1"), ("page_size", "20")],
        )
        .await?;

    if envelope.code != 0 {
        return Err(AppError::UpstreamError {
            status: Some(200),
            message: format!(
                "全量投稿接口受限（{arc_reason}），且公开合集接口返回错误 code={}: {}",
                envelope.code, envelope.message
            ),
        });
    }

    let items_lists = envelope.data.and_then(|d| d.items_lists);
    let mut seen = HashSet::new();
    let mut all_videos: Vec<VideoSummary> = Vec::new();

    if let Some(lists) = items_lists {
        for group in lists
            .seasons_list
            .unwrap_or_default()
            .into_iter()
            .chain(lists.series_list.unwrap_or_default())
        {
            for arch in group.archives.unwrap_or_default() {
                if let Some(video) = arch.into_summary(mid, author_name, author_face) {
                    if seen.insert(video.bvid.clone()) {
                        all_videos.push(video);
                    }
                }
            }
        }
    }

    match order {
        "click" | "stow" => all_videos.sort_by_key(|a| std::cmp::Reverse(a.view_count)),
        _ => all_videos.sort_by_key(|a| std::cmp::Reverse(a.published_at)),
    }

    let total = all_videos.len() as u64;
    let start = ((page - 1) * page_size) as usize;
    let end = (start + page_size as usize).min(all_videos.len());
    let sliced = if start < all_videos.len() {
        all_videos[start..end].to_vec()
    } else {
        Vec::new()
    };

    let sort_note = if order == "stow" {
        "公开合集接口不含收藏数，已暂按播放量排序。"
    } else {
        ""
    };

    let notice = if all_videos.is_empty() {
        format!(
            "官方全量投稿接口在匿名访问下返回 {arc_reason}，且该 UP 主暂无可匿名读取的公开合集/系列视频；如需查看完整投稿列表，可在后端配置本人授权 Cookie。"
        )
    } else {
        format!(
            "官方全量投稿接口在匿名访问下返回 {arc_reason}，当前仅展示来自公开合集/系列的 {total} 条真实视频。{sort_note}如需完整投稿列表，可在后端配置本人授权 Cookie。"
        )
    };

    Ok(UpVideosResponse {
        mid,
        items: sliced,
        order: order.to_string(),
        page,
        page_size,
        has_more: end < all_videos.len(),
        total: Some(total),
        source: "seasons_series".to_string(),
        source_endpoint: SEASONS_ENDPOINT.to_string(),
        is_partial: true,
        notice: Some(notice),
        cached: false,
    })
}
