use axum::extract::{Query, State};
use axum::Json;
use serde::Deserialize;

use crate::error::AppError;
use crate::models::feed::BiliEnvelope;
use crate::models::search::{
    BangumiSummary, RawSearchBangumi, RawSearchUser, RawSearchVideo, SearchApiData,
    SearchResponse, UserSummary,
};
use crate::state::AppState;

const SEARCH_ENDPOINT: &str = "/x/web-interface/wbi/search/type";
const DEFAULT_PAGE_SIZE: u32 = 20;
const MAX_PAGE: u32 = 50;

#[derive(Debug, Deserialize)]
pub struct SearchQuery {
    #[serde(default)]
    pub keyword: String,
    #[serde(default, rename = "type")]
    pub search_type: Option<String>,
    #[serde(default)]
    pub order: Option<String>,
    #[serde(default)]
    pub page: Option<u32>,
}

fn ensure_bili_ok<T>(envelope: BiliEnvelope<T>) -> Result<T, AppError> {
    if envelope.code != 0 {
        let hint = match envelope.code {
            -101 => "（接口要求登录态）",
            -352 => "（触发上游风控校验，请稍后重试或配置授权 Cookie）",
            -412 => "（请求被上游拦截）",
            _ => "",
        };
        return Err(AppError::UpstreamError {
            status: Some(200),
            message: format!(
                "Bilibili 搜索接口返回错误 code={}: {}{hint}",
                envelope.code, envelope.message
            ),
        });
    }
    envelope.data.ok_or_else(|| AppError::UpstreamError {
        status: Some(200),
        message: "Bilibili 搜索接口返回空 data 字段".to_string(),
    })
}

pub async fn search(
    State(state): State<AppState>,
    Query(query): Query<SearchQuery>,
) -> Result<Json<SearchResponse>, AppError> {
    let keyword = query.keyword.trim().to_string();
    if keyword.is_empty() {
        return Err(AppError::BadRequest("搜索关键词不能为空".to_string()));
    }
    if keyword.chars().count() > 100 {
        return Err(AppError::BadRequest("搜索关键词过长（最多 100 个字符）".to_string()));
    }

    let search_type = query
        .search_type
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("video")
        .to_lowercase();
    let page = query.page.unwrap_or(1).clamp(1, MAX_PAGE);

    let (upstream_type, normalized_order, user_type_param) = match search_type.as_str() {
        "video" => {
            let order = match query.order.as_deref().unwrap_or("totalrank") {
                "click" | "pubdate" | "dm" | "stow" | "totalrank" => {
                    query.order.as_deref().unwrap_or("totalrank").to_string()
                }
                _ => "totalrank".to_string(),
            };
            ("video", order, None)
        }
        "up" | "user" => {
            let order = match query.order.as_deref().unwrap_or("0") {
                "fans" | "level" | "0" => query.order.as_deref().unwrap_or("0").to_string(),
                _ => "0".to_string(),
            };
            let user_type = if search_type == "up" { "1" } else { "0" };
            ("bili_user", order, Some(user_type))
        }
        "bangumi" => ("media_bangumi", "default".to_string(), None),
        other => {
            return Err(AppError::BadRequest(format!("不支持的搜索类型: {other}")));
        }
    };

    let cache_key = format!("search:{search_type}:{normalized_order}:p{page}:kw:{keyword}");
    if let Some(cached_val) = state.cache.get(&cache_key).await {
        if let Ok(mut cached_resp) = serde_json::from_value::<SearchResponse>(cached_val) {
            cached_resp.cached = true;
            return Ok(Json(cached_resp));
        }
    }

    let page_str = page.to_string();
    let mut params: Vec<(&str, &str)> = vec![
        ("search_type", upstream_type),
        ("keyword", &keyword),
        ("page", &page_str),
    ];
    if upstream_type == "video" {
        params.push(("order", &normalized_order));
    } else if upstream_type == "bili_user" {
        params.push(("order", &normalized_order));
        params.push(("order_sort", "0"));
        if let Some(ut) = user_type_param {
            params.push(("user_type", ut));
        }
    }

    let envelope: BiliEnvelope<SearchApiData> =
        state.client.get_json(SEARCH_ENDPOINT, &params).await?;
    let data = ensure_bili_ok(envelope)?;
    let raw_results = data.result.unwrap_or_default();

    let mut videos = Vec::new();
    let mut users: Vec<UserSummary> = Vec::new();
    let mut bangumi: Vec<BangumiSummary> = Vec::new();

    match upstream_type {
        "video" => {
            for val in raw_results {
                if let Ok(raw) = serde_json::from_value::<RawSearchVideo>(val) {
                    if let Some(v) = raw.into_summary() {
                        videos.push(v);
                    }
                }
            }
        }
        "bili_user" => {
            for val in raw_results {
                if let Ok(raw) = serde_json::from_value::<RawSearchUser>(val) {
                    if let Some(u) = raw.into_summary() {
                        users.push(u);
                    }
                }
            }
        }
        "media_bangumi" => {
            for val in raw_results {
                if let Ok(raw) = serde_json::from_value::<RawSearchBangumi>(val) {
                    if let Some(b) = raw.into_summary() {
                        bangumi.push(b);
                    }
                }
            }
        }
        _ => {}
    }

    let response = SearchResponse {
        search_type,
        keyword,
        order: normalized_order,
        page: if data.page > 0 { data.page } else { page },
        page_size: if data.pagesize > 0 {
            data.pagesize
        } else {
            DEFAULT_PAGE_SIZE
        },
        total_results: data.num_results,
        total_pages: data.num_pages,
        source_endpoint: SEARCH_ENDPOINT.to_string(),
        cached: false,
        videos,
        users,
        bangumi,
    };

    if let Ok(val) = serde_json::to_value(&response) {
        state.cache.set(cache_key, val).await;
    }

    Ok(Json(response))
}
