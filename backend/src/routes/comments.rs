use axum::extract::{Path, Query, State};
use axum::Json;
use serde::Deserialize;

use crate::error::AppError;
use crate::models::comment::{
    CommentItem, CommentsResponse, PostCommentResponse, RawAddReplyData, RawReplyMainData,
    RawSubReplyData, SubRepliesResponse,
};
use crate::models::feed::BiliEnvelope;
use crate::models::search::{RawSearchVideo, SearchApiData};
use crate::models::video::{RawViewData, VideoDetailResponse};
use crate::state::AppState;

const VIEW_ENDPOINT: &str = "/x/web-interface/view";
const SEARCH_ENDPOINT: &str = "/x/web-interface/wbi/search/type";
const REPLY_MAIN_ENDPOINT: &str = "/x/v2/reply/main";
const SUB_REPLY_ENDPOINT: &str = "/x/v2/reply/reply";
const ADD_REPLY_ENDPOINT: &str = "/x/v2/reply/add";

fn is_valid_bvid(bvid: &str) -> bool {
    bvid.len() == 12
        && bvid.starts_with("BV")
        && bvid[2..].bytes().all(|b| b.is_ascii_alphanumeric())
}

#[derive(Debug, Deserialize)]
pub struct CommentsQuery {
    #[serde(default)]
    pub sort: Option<String>,
    #[serde(default)]
    pub next: Option<i64>,
    #[serde(default)]
    pub ps: Option<u32>,
}

#[derive(Debug, Deserialize)]
pub struct SubRepliesQuery {
    #[serde(default)]
    pub page: Option<u32>,
    #[serde(default)]
    pub page_size: Option<u32>,
}

#[derive(Debug, Deserialize)]
pub struct PostCommentBody {
    pub message: String,
    #[serde(default)]
    pub root: Option<String>,
    #[serde(default)]
    pub parent: Option<String>,
}

async fn resolve_aid(state: &AppState, bvid: &str) -> Result<u64, AppError> {
    let aid_cache_key = format!("video:aid:{bvid}");
    if let Some(cached) = state.cache.get(&aid_cache_key).await {
        if let Some(aid) = cached.as_u64() {
            if aid > 0 {
                return Ok(aid);
            }
        }
    }

    // Reuse cached video detail if it already carries aid.
    let detail_cache_key = format!("video:detail:{bvid}");
    if let Some(cached_val) = state.cache.get(&detail_cache_key).await {
        if let Ok(detail) = serde_json::from_value::<VideoDetailResponse>(cached_val) {
            if let Some(aid) = detail.aid {
                if aid > 0 {
                    state
                        .cache
                        .set(aid_cache_key, serde_json::Value::from(aid))
                        .await;
                    return Ok(aid);
                }
            }
        }
    }

    // Try primary view endpoint first.
    if let Ok(env) = state
        .client
        .get_json::<BiliEnvelope<RawViewData>>(VIEW_ENDPOINT, &[("bvid", bvid)])
        .await
    {
        if env.code == 0 {
            if let Some(data) = env.data {
                if data.aid > 0 {
                    state
                        .cache
                        .set(aid_cache_key, serde_json::Value::from(data.aid))
                        .await;
                    return Ok(data.aid);
                }
            }
        }
    }

    // Fallback: resolve aid via exact BV match on official video search API.
    let search_env: BiliEnvelope<SearchApiData> = state
        .client
        .get_json(
            SEARCH_ENDPOINT,
            &[("search_type", "video"), ("keyword", bvid), ("page", "1")],
        )
        .await?;
    if search_env.code != 0 {
        return Err(AppError::UpstreamError {
            status: Some(200),
            message: format!(
                "无法解析视频 AID（搜索接口返回 code={}: {}）",
                search_env.code, search_env.message
            ),
        });
    }

    let aid = search_env
        .data
        .and_then(|d| d.result)
        .and_then(|list| {
            list.into_iter().find_map(|val| {
                let raw = serde_json::from_value::<RawSearchVideo>(val).ok()?;
                if raw.bvid.eq_ignore_ascii_case(bvid) {
                    raw.aid.filter(|&a| a > 0)
                } else {
                    None
                }
            })
        })
        .ok_or_else(|| AppError::UpstreamError {
            status: Some(200),
            message: format!("未找到视频 {bvid} 对应的评论区 AID"),
        })?;

    state
        .cache
        .set(aid_cache_key, serde_json::Value::from(aid))
        .await;
    Ok(aid)
}

pub async fn get_comments(
    State(state): State<AppState>,
    Path(bvid): Path<String>,
    Query(query): Query<CommentsQuery>,
) -> Result<Json<CommentsResponse>, AppError> {
    let bvid = bvid.trim().to_string();
    if !is_valid_bvid(&bvid) {
        return Err(AppError::BadRequest(format!("无效的 BV 号格式: {bvid}")));
    }

    let sort = match query.sort.as_deref().unwrap_or("hot") {
        "new" | "time" => "new",
        _ => "hot",
    };
    let mode = if sort == "new" { "2" } else { "3" };
    let next = query.next.unwrap_or(0).max(0);
    let ps = query.ps.unwrap_or(20).clamp(1, 30);
    let can_post = state.cookies.can_post_comment().await;

    let cache_key = format!("video:comments:{bvid}:{sort}:n{next}:ps{ps}");
    if let Some(cached_val) = state.cache.get(&cache_key).await {
        if let Ok(mut cached_resp) = serde_json::from_value::<CommentsResponse>(cached_val) {
            cached_resp.cached = true;
            cached_resp.can_post = can_post;
            return Ok(Json(cached_resp));
        }
    }

    let aid = resolve_aid(&state, &bvid).await?;
    let oid_str = aid.to_string();
    let next_str = next.to_string();
    let ps_str = ps.to_string();

    let env: BiliEnvelope<RawReplyMainData> = state
        .client
        .get_json(
            REPLY_MAIN_ENDPOINT,
            &[
                ("type", "1"),
                ("oid", &oid_str),
                ("mode", mode),
                ("next", &next_str),
                ("ps", &ps_str),
            ],
        )
        .await?;

    if env.code != 0 {
        let hint = match env.code {
            12002 => "（该视频已关闭评论区）",
            -403 => "（访问权限不足）",
            -352 => "（触发上游风控校验）",
            _ => "",
        };
        return Err(AppError::UpstreamError {
            status: Some(200),
            message: format!(
                "评论接口返回错误 code={}: {}{hint}",
                env.code, env.message
            ),
        });
    }

    let data = env.data.ok_or_else(|| AppError::UpstreamError {
        status: Some(200),
        message: "评论接口返回空 data 字段".to_string(),
    })?;

    let cursor = data.cursor.unwrap_or(crate::models::comment::RawReplyCursor {
        next: 0,
        is_end: true,
        all_count: 0,
    });

    let top_comments: Vec<CommentItem> = if next == 0 {
        data.top_replies
            .unwrap_or_default()
            .into_iter()
            .map(|r| r.into_comment(true))
            .collect()
    } else {
        Vec::new()
    };

    let items: Vec<CommentItem> = data
        .replies
        .unwrap_or_default()
        .into_iter()
        .map(|r| r.into_comment(false))
        .collect();

    let response = CommentsResponse {
        bvid,
        aid,
        sort: sort.to_string(),
        next_cursor: cursor.next,
        is_end: cursor.is_end || (items.is_empty() && top_comments.is_empty()),
        total_count: cursor.all_count,
        can_post,
        top_comments,
        items,
        source_endpoint: REPLY_MAIN_ENDPOINT.to_string(),
        cached: false,
    };

    if let Ok(val) = serde_json::to_value(&response) {
        state.cache.set(cache_key, val).await;
    }

    Ok(Json(response))
}

pub async fn get_sub_replies(
    State(state): State<AppState>,
    Path((bvid, root)): Path<(String, String)>,
    Query(query): Query<SubRepliesQuery>,
) -> Result<Json<SubRepliesResponse>, AppError> {
    let bvid = bvid.trim().to_string();
    let root = root.trim().to_string();
    if !is_valid_bvid(&bvid) {
        return Err(AppError::BadRequest(format!("无效的 BV 号格式: {bvid}")));
    }
    if root.is_empty() || !root.bytes().all(|b| b.is_ascii_digit()) {
        return Err(AppError::BadRequest("无效的根评论 ID".to_string()));
    }

    let page = query.page.unwrap_or(1).clamp(1, 50);
    let page_size = query.page_size.unwrap_or(10).clamp(1, 20);
    let cache_key = format!("video:subreply:{bvid}:{root}:p{page}:ps{page_size}");
    if let Some(cached_val) = state.cache.get(&cache_key).await {
        if let Ok(mut cached_resp) = serde_json::from_value::<SubRepliesResponse>(cached_val) {
            cached_resp.cached = true;
            return Ok(Json(cached_resp));
        }
    }

    let aid = resolve_aid(&state, &bvid).await?;
    let oid_str = aid.to_string();
    let pn_str = page.to_string();
    let ps_str = page_size.to_string();

    let env: BiliEnvelope<RawSubReplyData> = state
        .client
        .get_json(
            SUB_REPLY_ENDPOINT,
            &[
                ("type", "1"),
                ("oid", &oid_str),
                ("root", &root),
                ("pn", &pn_str),
                ("ps", &ps_str),
            ],
        )
        .await?;

    if env.code != 0 {
        return Err(AppError::UpstreamError {
            status: Some(200),
            message: format!(
                "评论回复接口返回错误 code={}: {}",
                env.code, env.message
            ),
        });
    }

    let data = env.data.ok_or_else(|| AppError::UpstreamError {
        status: Some(200),
        message: "评论回复接口返回空 data 字段".to_string(),
    })?;
    let total_count = data.page.map(|p| p.count).unwrap_or(0);
    let items: Vec<CommentItem> = data
        .replies
        .unwrap_or_default()
        .into_iter()
        .map(|r| r.into_comment(false))
        .collect();

    let response = SubRepliesResponse {
        bvid,
        aid,
        root,
        page,
        page_size,
        total_count,
        items,
        source_endpoint: SUB_REPLY_ENDPOINT.to_string(),
        cached: false,
    };

    if let Ok(val) = serde_json::to_value(&response) {
        state.cache.set(cache_key, val).await;
    }

    Ok(Json(response))
}

pub async fn post_comment(
    State(state): State<AppState>,
    Path(bvid): Path<String>,
    Json(body): Json<PostCommentBody>,
) -> Result<Json<PostCommentResponse>, AppError> {
    let bvid = bvid.trim().to_string();
    if !is_valid_bvid(&bvid) {
        return Err(AppError::BadRequest(format!("无效的 BV 号格式: {bvid}")));
    }

    let message = body.message.trim().to_string();
    if message.is_empty() {
        return Err(AppError::BadRequest("评论内容不能为空".to_string()));
    }
    if message.chars().count() > 1000 {
        return Err(AppError::BadRequest("评论内容不能超过 1000 个字符".to_string()));
    }

    // Require explicit user-authorized Cookie containing SESSDATA and bili_jct.
    let has_sess = state.cookies.cookie_field("SESSDATA").await.is_some();
    let Some(csrf) = state.cookies.cookie_field("bili_jct").await else {
        return Err(AppError::Unauthorized(
            "发表评论需要后端配置本人授权 Cookie（含 SESSDATA 与 bili_jct）。".to_string(),
        ));
    };
    if !has_sess {
        return Err(AppError::Unauthorized(
            "发表评论需要后端配置本人授权 Cookie（含 SESSDATA 与 bili_jct）。".to_string(),
        ));
    }

    let aid = resolve_aid(&state, &bvid).await?;
    let oid_str = aid.to_string();
    let mut form: Vec<(&str, &str)> = vec![
        ("type", "1"),
        ("oid", &oid_str),
        ("message", &message),
        ("csrf", &csrf),
    ];
    let root_val = body.root.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let parent_val = body.parent.as_deref().map(str::trim).filter(|s| !s.is_empty());
    if let Some(r) = root_val {
        form.push(("root", r));
    }
    if let Some(p) = parent_val {
        form.push(("parent", p));
    }

    let env: BiliEnvelope<RawAddReplyData> = state
        .client
        .post_form(ADD_REPLY_ENDPOINT, &form)
        .await?;

    if env.code != 0 {
        return Err(AppError::UpstreamError {
            status: Some(200),
            message: format!(
                "发表评论失败 code={}: {}",
                env.code, env.message
            ),
        });
    }

    let rpid = env.data.map(|d| d.rpid.to_string()).unwrap_or_default();
    Ok(Json(PostCommentResponse {
        rpid,
        message: "评论发布成功".to_string(),
    }))
}
