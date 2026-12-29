use serde::{Deserialize, Serialize};

use crate::models::feed::{normalize_https_url, VideoSummary};

#[derive(Debug, Deserialize)]
pub struct SearchApiData {
    #[serde(default)]
    pub page: u32,
    #[serde(default)]
    pub pagesize: u32,
    #[serde(default, rename = "numResults")]
    pub num_results: u64,
    #[serde(default, rename = "numPages")]
    pub num_pages: u32,
    #[serde(default)]
    pub result: Option<Vec<serde_json::Value>>,
}

#[derive(Debug, Deserialize)]
pub struct RawSearchVideo {
    #[serde(default)]
    pub aid: Option<u64>,
    #[serde(default)]
    pub bvid: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub pic: String,
    #[serde(default)]
    pub duration: Option<String>,
    #[serde(default)]
    pub mid: u64,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub upic: Option<String>,
    #[serde(default)]
    pub play: Option<u64>,
    #[serde(default)]
    pub video_review: Option<u64>,
    #[serde(default)]
    pub like: Option<u64>,
    #[serde(default)]
    pub pubdate: Option<i64>,
    #[serde(default)]
    pub typename: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct RawSearchUser {
    #[serde(default)]
    pub mid: u64,
    #[serde(default)]
    pub uname: String,
    #[serde(default)]
    pub upic: String,
    #[serde(default)]
    pub usign: String,
    #[serde(default)]
    pub fans: u64,
    #[serde(default)]
    pub videos: u64,
    #[serde(default)]
    pub level: u8,
    #[serde(default)]
    pub is_upuser: i64,
    #[serde(default)]
    pub official_verify: Option<RawOfficialVerify>,
}

#[derive(Debug, Deserialize)]
pub struct RawOfficialVerify {
    #[serde(default)]
    pub desc: String,
}

#[derive(Debug, Deserialize)]
pub struct RawSearchBangumi {
    #[serde(default)]
    pub media_id: u64,
    #[serde(default)]
    pub season_id: u64,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub cover: String,
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub areas: String,
    #[serde(default)]
    pub styles: String,
    #[serde(default)]
    pub index_show: String,
    #[serde(default)]
    pub pubtime: i64,
    #[serde(default)]
    pub media_score: Option<RawMediaScore>,
}

#[derive(Debug, Deserialize)]
pub struct RawMediaScore {
    #[serde(default)]
    pub score: f64,
    #[serde(default)]
    pub user_count: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UserSummary {
    pub mid: u64,
    pub name: String,
    pub face: String,
    pub sign: String,
    pub fans: u64,
    pub videos: u64,
    pub level: u8,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub official_title: Option<String>,
    pub is_up: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BangumiSummary {
    pub media_id: u64,
    pub season_id: u64,
    pub title: String,
    pub cover: String,
    pub url: String,
    pub areas: String,
    pub styles: String,
    pub index_show: String,
    pub pubtime: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub score: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub score_count: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchResponse {
    pub search_type: String,
    pub keyword: String,
    pub order: String,
    pub page: u32,
    pub page_size: u32,
    pub total_results: u64,
    pub total_pages: u32,
    pub source_endpoint: String,
    pub cached: bool,
    pub videos: Vec<VideoSummary>,
    pub users: Vec<UserSummary>,
    pub bangumi: Vec<BangumiSummary>,
}

/// Removes HTML highlight markup (e.g., `<em class="keyword">...</em>`) and decodes basic entities.
pub fn strip_html_tags(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut in_tag = false;
    for ch in input.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
        .trim()
        .to_string()
}

/// Parses Bilibili search duration strings like `"7:40"` or `"1:02:15"` into seconds.
pub fn parse_duration_str(raw: &str) -> u64 {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return 0;
    }
    let parts: Vec<u64> = trimmed
        .split(':')
        .filter_map(|p| p.trim().parse::<u64>().ok())
        .collect();
    match parts.as_slice() {
        [secs] => *secs,
        [mins, secs] => mins * 60 + secs,
        [hours, mins, secs] => hours * 3600 + mins * 60 + secs,
        _ => 0,
    }
}

impl RawSearchVideo {
    pub fn into_summary(self) -> Option<VideoSummary> {
        let bvid = self.bvid.trim().to_string();
        let title = strip_html_tags(&self.title);
        if bvid.is_empty() || title.is_empty() {
            return None;
        }
        Some(VideoSummary {
            bvid,
            title,
            cover: normalize_https_url(&self.pic),
            duration_secs: self.duration.as_deref().map(parse_duration_str).unwrap_or(0),
            author_mid: self.mid,
            author_name: self.author.trim().to_string(),
            author_face: self
                .upic
                .as_deref()
                .map(normalize_https_url)
                .filter(|s| !s.is_empty()),
            view_count: self.play.unwrap_or(0),
            danmaku_count: self.video_review.unwrap_or(0),
            like_count: self.like,
            published_at: self.pubdate.unwrap_or(0),
            reason: None,
            category_name: self
                .typename
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty()),
        })
    }
}

impl RawSearchUser {
    pub fn into_summary(self) -> Option<UserSummary> {
        if self.mid == 0 {
            return None;
        }
        let official_title = self
            .official_verify
            .map(|o| o.desc.trim().to_string())
            .filter(|s| !s.is_empty());

        Some(UserSummary {
            mid: self.mid,
            name: strip_html_tags(&self.uname),
            face: normalize_https_url(&self.upic),
            sign: self.usign.trim().to_string(),
            fans: self.fans,
            videos: self.videos,
            level: self.level,
            official_title,
            is_up: self.is_upuser == 1 || self.videos > 0,
        })
    }
}

impl RawSearchBangumi {
    pub fn into_summary(self) -> Option<BangumiSummary> {
        let title = strip_html_tags(&self.title);
        if title.is_empty() {
            return None;
        }
        let (score, score_count) = match self.media_score {
            Some(ms) if ms.score > 0.0 => (Some(ms.score), Some(ms.user_count)),
            _ => (None, None),
        };
        Some(BangumiSummary {
            media_id: self.media_id,
            season_id: self.season_id,
            title,
            cover: normalize_https_url(&self.cover),
            url: normalize_https_url(&self.url),
            areas: self.areas.trim().to_string(),
            styles: self.styles.trim().to_string(),
            index_show: self.index_show.trim().to_string(),
            pubtime: self.pubtime,
            score,
            score_count,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_highlight_html_and_decodes_entities() {
        assert_eq!(
            strip_html_tags(r#"<em class="keyword">Rust</em> &amp; Axum 教程"#),
            "Rust & Axum 教程"
        );
    }

    #[test]
    fn parses_duration_formats() {
        assert_eq!(parse_duration_str("7:40"), 460);
        assert_eq!(parse_duration_str("1:02:15"), 3735);
        assert_eq!(parse_duration_str("45"), 45);
        assert_eq!(parse_duration_str(""), 0);
    }
}
