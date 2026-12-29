use serde::{Deserialize, Serialize};

/// Standard wrapper returned by most Bilibili web APIs.
#[derive(Debug, Deserialize)]
pub struct BiliEnvelope<T> {
    pub code: i64,
    #[serde(default)]
    pub message: String,
    pub data: Option<T>,
}

/// Raw response from `GET /x/web-interface/wbi/index/top/feed/rcmd`.
#[derive(Debug, Deserialize)]
pub struct RcmdData {
    pub item: Option<Vec<RawVideoItem>>,
}

/// Raw response from `GET /x/web-interface/popular` and `GET /x/web-interface/ranking/v2`.
#[derive(Debug, Deserialize)]
pub struct ListData {
    pub list: Option<Vec<RawVideoItem>>,
    pub no_more: Option<bool>,
}

#[derive(Debug, Deserialize)]
pub struct RawVideoItem {
    #[serde(default)]
    pub bvid: String,
    #[serde(default)]
    pub goto: Option<String>,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub pic: String,
    #[serde(default)]
    pub duration: Option<u64>,
    #[serde(default)]
    pub pubdate: Option<i64>,
    #[serde(default)]
    pub tname: Option<String>,
    #[serde(default)]
    pub owner: Option<RawOwner>,
    #[serde(default)]
    pub stat: Option<RawStat>,
    #[serde(default)]
    pub rcmd_reason: Option<RawRcmdReason>,
}

#[derive(Debug, Deserialize)]
pub struct RawOwner {
    #[serde(default)]
    pub mid: u64,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub face: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct RawStat {
    #[serde(default)]
    pub view: Option<u64>,
    #[serde(default)]
    pub danmaku: Option<u64>,
    #[serde(default)]
    pub like: Option<u64>,
}

#[derive(Debug, Deserialize)]
#[serde(untagged)]
pub enum RawRcmdReason {
    Text(String),
    Object {
        #[serde(default)]
        content: Option<String>,
    },
}

impl RawRcmdReason {
    fn into_text(self) -> Option<String> {
        let s = match self {
            RawRcmdReason::Text(t) => t,
            RawRcmdReason::Object { content } => content.unwrap_or_default(),
        };
        let trimmed = s.trim();
        (!trimmed.is_empty()).then(|| trimmed.to_string())
    }
}

/// Normalized video summary returned by Nekorabli to the frontend.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct VideoSummary {
    pub bvid: String,
    pub title: String,
    pub cover: String,
    pub duration_secs: u64,
    pub author_mid: u64,
    pub author_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub author_face: Option<String>,
    pub view_count: u64,
    pub danmaku_count: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub like_count: Option<u64>,
    pub published_at: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub category_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FeedResponse {
    pub items: Vec<VideoSummary>,
    pub category: String,
    pub source: String,
    pub source_endpoint: String,
    pub page: u32,
    pub page_size: u32,
    pub has_more: bool,
    pub cached: bool,
    pub fetched_at: i64,
}

pub fn normalize_https_url(raw: &str) -> String {
    let trimmed = raw.trim();
    if let Some(rest) = trimmed.strip_prefix("http://") {
        format!("https://{rest}")
    } else if trimmed.starts_with("//") {
        format!("https:{trimmed}")
    } else {
        trimmed.to_string()
    }
}

impl RawVideoItem {
    /// Converts a raw upstream video record into a normalized `VideoSummary`.
    /// When `require_av_goto` is true (used for the mixed homepage rcmd stream),
    /// non-video entries such as ads/live/bangumi cards are skipped cleanly.
    pub fn into_summary(self, require_av_goto: bool) -> Option<VideoSummary> {
        if require_av_goto && self.goto.as_deref() != Some("av") {
            return None;
        }
        let bvid = self.bvid.trim().to_string();
        let title = self.title.trim().to_string();
        if bvid.is_empty() || title.is_empty() {
            return None;
        }

        let owner = self.owner.unwrap_or(RawOwner {
            mid: 0,
            name: String::new(),
            face: None,
        });
        let stat = self.stat.unwrap_or(RawStat {
            view: None,
            danmaku: None,
            like: None,
        });

        let author_face = owner
            .face
            .as_deref()
            .map(normalize_https_url)
            .filter(|s| !s.is_empty());

        let reason = self.rcmd_reason.and_then(RawRcmdReason::into_text);

        let category_name = self
            .tname
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        Some(VideoSummary {
            bvid,
            title,
            cover: normalize_https_url(&self.pic),
            duration_secs: self.duration.unwrap_or(0),
            author_mid: owner.mid,
            author_name: owner.name.trim().to_string(),
            author_face,
            view_count: stat.view.unwrap_or(0),
            danmaku_count: stat.danmaku.unwrap_or(0),
            like_count: stat.like,
            published_at: self.pubdate.unwrap_or(0),
            reason,
            category_name,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn upgrades_http_and_protocol_relative_urls() {
        assert_eq!(
            normalize_https_url("http://i2.hdslb.com/bfs/archive/abc.jpg"),
            "https://i2.hdslb.com/bfs/archive/abc.jpg"
        );
        assert_eq!(
            normalize_https_url("//i1.hdslb.com/bfs/face/def.jpg"),
            "https://i1.hdslb.com/bfs/face/def.jpg"
        );
        assert_eq!(
            normalize_https_url("https://i0.hdslb.com/a.jpg"),
            "https://i0.hdslb.com/a.jpg"
        );
    }

    #[test]
    fn filters_non_av_items_on_rcmd_stream() {
        let ad: RawVideoItem = serde_json::from_str(
            r#"{"goto":"ad","bvid":"BV123","title":"ad banner","pic":"http://i0.hdslb.com/x.jpg"}"#,
        )
        .unwrap();
        assert!(ad.into_summary(true).is_none());

        let video: RawVideoItem = serde_json::from_str(
            r#"{
                "goto":"av",
                "bvid":"BV1test12345",
                "title":"测试标题",
                "pic":"http://i2.hdslb.com/bfs/archive/test.jpg",
                "duration":125,
                "pubdate":1700000000,
                "owner":{"mid":42,"name":"测试UP","face":"http://i1.hdslb.com/face.jpg"},
                "stat":{"view":1234,"danmaku":56,"like":78},
                "rcmd_reason":{"content":"十万点赞"}
            }"#,
        )
        .unwrap();

        let summary = video.into_summary(true).expect("valid av video");
        assert_eq!(summary.bvid, "BV1test12345");
        assert_eq!(summary.cover, "https://i2.hdslb.com/bfs/archive/test.jpg");
        assert_eq!(
            summary.author_face.as_deref(),
            Some("https://i1.hdslb.com/face.jpg")
        );
        assert_eq!(summary.reason.as_deref(), Some("十万点赞"));
        assert_eq!(summary.view_count, 1234);
        assert_eq!(summary.danmaku_count, 56);
    }
}
