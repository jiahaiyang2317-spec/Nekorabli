use std::time::Duration;

use axum::extract::{Path, Query, State};
use axum::Json;
use serde::Deserialize;

use crate::error::AppError;
use crate::models::danmaku::{parse_danmaku_xml, DanmakuResponse};
use crate::state::AppState;

const DANMAKU_ENDPOINT: &str = "/x/v1/dm/list.so";
const DANMAKU_CACHE_TTL: Duration = Duration::from_secs(120);

fn is_valid_bvid(bvid: &str) -> bool {
    bvid.len() == 12
        && bvid.starts_with("BV")
        && bvid[2..].bytes().all(|b| b.is_ascii_alphanumeric())
}

#[derive(Debug, Deserialize)]
pub struct DanmakuQuery {
    pub cid: u64,
}

pub async fn get_danmaku(
    State(state): State<AppState>,
    Path(bvid): Path<String>,
    Query(query): Query<DanmakuQuery>,
) -> Result<Json<DanmakuResponse>, AppError> {
    let bvid = bvid.trim().to_string();
    if !is_valid_bvid(&bvid) {
        return Err(AppError::BadRequest(format!("无效的 BV 号格式: {bvid}")));
    }
    if query.cid == 0 {
        return Err(AppError::BadRequest("无效的分 P cid".to_string()));
    }

    let cache_key = format!("video:danmaku:{bvid}:{}", query.cid);
    if let Some(cached_val) = state.cache.get(&cache_key).await {
        if let Ok(mut cached_resp) = serde_json::from_value::<DanmakuResponse>(cached_val) {
            cached_resp.cached = true;
            return Ok(Json(cached_resp));
        }
    }

    let oid_str = query.cid.to_string();
    let xml = state
        .client
        .get_text(DANMAKU_ENDPOINT, &[("oid", &oid_str)])
        .await?;

    let items = parse_danmaku_xml(&xml);
    let response = DanmakuResponse {
        bvid,
        cid: query.cid,
        total_count: items.len(),
        items,
        source_endpoint: DANMAKU_ENDPOINT.to_string(),
        cached: false,
    };

    if let Ok(val) = serde_json::to_value(&response) {
        state
            .cache
            .set_with_ttl(cache_key, val, DANMAKU_CACHE_TTL)
            .await;
    }

    Ok(Json(response))
}
