use std::time::{SystemTime, UNIX_EPOCH};

use axum::extract::{Query, State};
use axum::Json;
use serde::Deserialize;

use crate::error::AppError;
use crate::models::feed::{BiliEnvelope, FeedResponse, ListData, RcmdData, VideoSummary};
use crate::state::AppState;

const DEFAULT_PAGE_SIZE: u32 = 20;
const MAX_PAGE_SIZE: u32 = 30;
const MAX_PAGE: u32 = 20;

const RCMD_ENDPOINT: &str = "/x/web-interface/wbi/index/top/feed/rcmd";
const POPULAR_ENDPOINT: &str = "/x/web-interface/popular";
const RANKING_ENDPOINT: &str = "/x/web-interface/ranking/v2";

#[derive(Debug, Deserialize)]
pub struct FeedQuery {
    #[serde(default)]
    pub category: Option<String>,
    #[serde(default)]
    pub page: Option<u32>,
    #[serde(default)]
    pub page_size: Option<u32>,
    #[serde(default)]
    pub refresh: Option<bool>,
}

enum CategorySource {
    Recommend,
    Popular,
    Ranking { rid: u32 },
}

fn resolve_category(slug: &str) -> Result<CategorySource, AppError> {
    match slug {
        "recommend" => Ok(CategorySource::Recommend),
        "popular" => Ok(CategorySource::Popular),
        "knowledge" => Ok(CategorySource::Ranking { rid: 36 }),
        "tech" => Ok(CategorySource::Ranking { rid: 188 }),
        "anime" => Ok(CategorySource::Ranking { rid: 1 }),
        "music" => Ok(CategorySource::Ranking { rid: 3 }),
        "game" => Ok(CategorySource::Ranking { rid: 4 }),
        "cine" => Ok(CategorySource::Ranking { rid: 181 }),
        "life" => Ok(CategorySource::Ranking { rid: 160 }),
        "doc" => Ok(CategorySource::Ranking { rid: 177 }),
        "food" => Ok(CategorySource::Ranking { rid: 211 }),
        "sports" => Ok(CategorySource::Ranking { rid: 234 }),
        "fashion" => Ok(CategorySource::Ranking { rid: 155 }),
        other => Err(AppError::BadRequest(format!("不支持的分类参数: {other}"))),
    }
}

fn now_unix_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn ensure_bili_ok<T>(envelope: BiliEnvelope<T>, endpoint: &str) -> Result<T, AppError> {
    if envelope.code != 0 {
        let hint = match envelope.code {
            -101 => "（未登录或接口要求登录态）",
            -352 => "（触发上游风控校验，请稍后重试或配置授权 Cookie）",
            -404 => "（接口资源不存在或已下线）",
            -412 => "（请求被上游拦截）",
            _ => "",
        };
        return Err(AppError::UpstreamError {
            status: Some(200),
            message: format!(
                "Bilibili 接口 {endpoint} 返回错误 code={}: {}{hint}",
                envelope.code, envelope.message
            ),
        });
    }

    envelope.data.ok_or_else(|| AppError::UpstreamError {
        status: Some(200),
        message: format!("Bilibili 接口 {endpoint} 返回空 data 字段"),
    })
}

pub async fn get_feed(
    State(state): State<AppState>,
    Query(query): Query<FeedQuery>,
) -> Result<Json<FeedResponse>, AppError> {
    let category = query
        .category
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("recommend")
        .to_lowercase();
    let page = query.page.unwrap_or(1).clamp(1, MAX_PAGE);
    let page_size = query
        .page_size
        .unwrap_or(DEFAULT_PAGE_SIZE)
        .clamp(1, MAX_PAGE_SIZE);
    let refresh = query.refresh.unwrap_or(false);

    let source = resolve_category(&category)?;

    match source {
        CategorySource::Recommend => {
            fetch_recommend(&state, &category, page, page_size, refresh).await
        }
        CategorySource::Popular => {
            fetch_popular(&state, &category, page, page_size, refresh).await
        }
        CategorySource::Ranking { rid } => {
            fetch_ranking(&state, &category, rid, page, page_size, refresh).await
        }
    }
}

async fn fetch_recommend(
    state: &AppState,
    category: &str,
    page: u32,
    page_size: u32,
    refresh: bool,
) -> Result<Json<FeedResponse>, AppError> {
    let cache_key = format!("feed:recommend:p{page}:ps{page_size}");
    if !refresh {
        if let Some(cached_val) = state.cache.get(&cache_key).await {
            if let Ok(mut cached_resp) = serde_json::from_value::<FeedResponse>(cached_val) {
                cached_resp.cached = true;
                return Ok(Json(cached_resp));
            }
        }
    }

    let ps_str = page_size.to_string();
    let fresh_idx_str = page.to_string();
    let envelope: BiliEnvelope<RcmdData> = state
        .client
        .get_json(
            RCMD_ENDPOINT,
            &[("ps", &ps_str), ("fresh_idx", &fresh_idx_str)],
        )
        .await?;
    let data = ensure_bili_ok(envelope, RCMD_ENDPOINT)?;

    let items: Vec<VideoSummary> = data
        .item
        .unwrap_or_default()
        .into_iter()
        .filter_map(|raw| raw.into_summary(true))
        .collect();

    let response = FeedResponse {
        items,
        category: category.to_string(),
        source: "wbi_rcmd".to_string(),
        source_endpoint: RCMD_ENDPOINT.to_string(),
        page,
        page_size,
        has_more: page < MAX_PAGE,
        cached: false,
        fetched_at: now_unix_secs(),
    };

    if let Ok(val) = serde_json::to_value(&response) {
        state.cache.set(cache_key, val).await;
    }

    Ok(Json(response))
}

async fn fetch_popular(
    state: &AppState,
    category: &str,
    page: u32,
    page_size: u32,
    refresh: bool,
) -> Result<Json<FeedResponse>, AppError> {
    let cache_key = format!("feed:popular:p{page}:ps{page_size}");
    if !refresh {
        if let Some(cached_val) = state.cache.get(&cache_key).await {
            if let Ok(mut cached_resp) = serde_json::from_value::<FeedResponse>(cached_val) {
                cached_resp.cached = true;
                return Ok(Json(cached_resp));
            }
        }
    }

    let ps_str = page_size.to_string();
    let pn_str = page.to_string();
    let envelope: BiliEnvelope<ListData> = state
        .client
        .get_json(POPULAR_ENDPOINT, &[("ps", &ps_str), ("pn", &pn_str)])
        .await?;
    let data = ensure_bili_ok(envelope, POPULAR_ENDPOINT)?;
    let no_more = data.no_more.unwrap_or(false);

    let items: Vec<VideoSummary> = data
        .list
        .unwrap_or_default()
        .into_iter()
        .filter_map(|raw| raw.into_summary(false))
        .collect();

    let has_more = !no_more && !items.is_empty() && page < MAX_PAGE;

    let response = FeedResponse {
        items,
        category: category.to_string(),
        source: "popular".to_string(),
        source_endpoint: POPULAR_ENDPOINT.to_string(),
        page,
        page_size,
        has_more,
        cached: false,
        fetched_at: now_unix_secs(),
    };

    if let Ok(val) = serde_json::to_value(&response) {
        state.cache.set(cache_key, val).await;
    }

    Ok(Json(response))
}

async fn fetch_ranking(
    state: &AppState,
    category: &str,
    rid: u32,
    page: u32,
    page_size: u32,
    refresh: bool,
) -> Result<Json<FeedResponse>, AppError> {
    let cache_key = format!("feed:ranking:{rid}");
    let (all_items, cached, fetched_at) = if !refresh {
        if let Some(cached_val) = state.cache.get(&cache_key).await {
            if let Ok((items, ts)) =
                serde_json::from_value::<(Vec<VideoSummary>, i64)>(cached_val)
            {
                (items, true, ts)
            } else {
                fetch_ranking_upstream(state, rid, &cache_key).await?
            }
        } else {
            fetch_ranking_upstream(state, rid, &cache_key).await?
        }
    } else {
        fetch_ranking_upstream(state, rid, &cache_key).await?
    };

    let start = ((page - 1) * page_size) as usize;
    let end = (start + page_size as usize).min(all_items.len());
    let sliced = if start < all_items.len() {
        all_items[start..end].to_vec()
    } else {
        Vec::new()
    };
    let has_more = end < all_items.len();

    Ok(Json(FeedResponse {
        items: sliced,
        category: category.to_string(),
        source: "ranking_v2".to_string(),
        source_endpoint: RANKING_ENDPOINT.to_string(),
        page,
        page_size,
        has_more,
        cached,
        fetched_at,
    }))
}

async fn fetch_ranking_upstream(
    state: &AppState,
    rid: u32,
    cache_key: &str,
) -> Result<(Vec<VideoSummary>, bool, i64), AppError> {
    let rid_str = rid.to_string();
    let envelope: BiliEnvelope<ListData> = state
        .client
        .get_json(RANKING_ENDPOINT, &[("rid", &rid_str), ("type", "all")])
        .await?;
    let data = ensure_bili_ok(envelope, RANKING_ENDPOINT)?;

    let items: Vec<VideoSummary> = data
        .list
        .unwrap_or_default()
        .into_iter()
        .filter_map(|raw| raw.into_summary(false))
        .collect();
    let ts = now_unix_secs();

    if let Ok(val) = serde_json::to_value((&items, ts)) {
        state.cache.set(cache_key.to_string(), val).await;
    }

    Ok((items, false, ts))
}
