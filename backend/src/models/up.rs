use serde::{Deserialize, Serialize};

use crate::models::feed::{normalize_https_url, VideoSummary};

/// Raw response from `GET /x/web-interface/card?mid=...`.
#[derive(Debug, Deserialize)]
pub struct CardData {
    pub card: RawCardProfile,
    #[serde(default)]
    pub archive_count: u64,
    #[serde(default)]
    pub article_count: u64,
    #[serde(default)]
    pub follower: u64,
    #[serde(default)]
    pub like_num: u64,
}

#[derive(Debug, Deserialize)]
pub struct RawCardProfile {
    #[serde(default)]
    pub mid: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub face: String,
    #[serde(default)]
    pub sign: String,
    #[serde(default)]
    pub fans: u64,
    #[serde(default)]
    pub friend: u64,
    #[serde(rename = "Official")]
    pub official: Option<RawCardOfficial>,
    #[serde(default)]
    pub level_info: Option<RawLevelInfo>,
}

#[derive(Debug, Deserialize)]
pub struct RawCardOfficial {
    #[serde(default)]
    pub title: String,
}

#[derive(Debug, Deserialize)]
pub struct RawLevelInfo {
    #[serde(default)]
    pub current_level: u8,
}

/// Raw response from `GET /x/space/wbi/arc/search`.
#[derive(Debug, Deserialize)]
pub struct SpaceArcData {
    pub list: Option<SpaceArcList>,
    pub page: Option<SpaceArcPage>,
}

#[derive(Debug, Deserialize)]
pub struct SpaceArcList {
    pub vlist: Option<Vec<RawSpaceArcVideo>>,
}

#[derive(Debug, Deserialize)]
pub struct SpaceArcPage {
    #[serde(default)]
    pub count: u64,
}

#[derive(Debug, Deserialize)]
pub struct RawSpaceArcVideo {
    #[serde(default)]
    pub bvid: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub pic: String,
    #[serde(default)]
    pub length: Option<String>,
    #[serde(default)]
    pub created: Option<i64>,
    #[serde(default)]
    pub mid: u64,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub play: Option<u64>,
    #[serde(default)]
    pub video_review: Option<u64>,
}

/// Raw response from `GET /x/polymer/web-space/home/seasons_series`.
#[derive(Debug, Deserialize)]
pub struct SeasonsSeriesData {
    pub items_lists: Option<SeasonsItemsLists>,
}

#[derive(Debug, Deserialize)]
pub struct SeasonsItemsLists {
    pub seasons_list: Option<Vec<RawSeasonItem>>,
    pub series_list: Option<Vec<RawSeasonItem>>,
}

#[derive(Debug, Deserialize)]
pub struct RawSeasonItem {
    pub archives: Option<Vec<RawSeasonArchive>>,
}

#[derive(Debug, Deserialize)]
pub struct RawSeasonArchive {
    #[serde(default)]
    pub bvid: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub pic: String,
    #[serde(default)]
    pub duration: Option<u64>,
    #[serde(default)]
    pub pubdate: Option<i64>,
    #[serde(default)]
    pub stat: Option<RawArchiveStat>,
}

#[derive(Debug, Deserialize)]
pub struct RawArchiveStat {
    #[serde(default)]
    pub view: Option<u64>,
    #[serde(default)]
    pub danmaku: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpProfileResponse {
    pub mid: u64,
    pub name: String,
    pub face: String,
    pub sign: String,
    pub follower: u64,
    pub following: u64,
    pub archive_count: u64,
    pub article_count: u64,
    pub like_count: u64,
    pub level: u8,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub official_title: Option<String>,
    pub source_endpoint: String,
    pub cached: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpVideosResponse {
    pub mid: u64,
    pub items: Vec<VideoSummary>,
    pub order: String,
    pub page: u32,
    pub page_size: u32,
    pub has_more: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub total: Option<u64>,
    pub source: String,
    pub source_endpoint: String,
    pub is_partial: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notice: Option<String>,
    pub cached: bool,
}

impl CardData {
    pub fn into_response(self, fallback_mid: u64, source_endpoint: &str) -> UpProfileResponse {
        let mid = self.card.mid.parse::<u64>().unwrap_or(fallback_mid);
        let follower = if self.follower > 0 {
            self.follower
        } else {
            self.card.fans
        };
        let official_title = self
            .card
            .official
            .map(|o| o.title.trim().to_string())
            .filter(|s| !s.is_empty());
        let level = self
            .card
            .level_info
            .map(|l| l.current_level)
            .unwrap_or(0);

        UpProfileResponse {
            mid,
            name: self.card.name.trim().to_string(),
            face: normalize_https_url(&self.card.face),
            sign: self.card.sign.trim().to_string(),
            follower,
            following: self.card.friend,
            archive_count: self.archive_count,
            article_count: self.article_count,
            like_count: self.like_num,
            level,
            official_title,
            source_endpoint: source_endpoint.to_string(),
            cached: false,
        }
    }
}

impl RawSeasonArchive {
    pub fn into_summary(
        self,
        author_mid: u64,
        author_name: &str,
        author_face: Option<&str>,
    ) -> Option<VideoSummary> {
        let bvid = self.bvid.trim().to_string();
        let title = self.title.trim().to_string();
        if bvid.is_empty() || title.is_empty() {
            return None;
        }
        let stat = self.stat.unwrap_or(RawArchiveStat {
            view: None,
            danmaku: None,
        });
        Some(VideoSummary {
            bvid,
            title,
            cover: normalize_https_url(&self.pic),
            duration_secs: self.duration.unwrap_or(0),
            author_mid,
            author_name: author_name.to_string(),
            author_face: author_face.map(ToOwned::to_owned),
            view_count: stat.view.unwrap_or(0),
            danmaku_count: stat.danmaku.unwrap_or(0),
            like_count: None,
            published_at: self.pubdate.unwrap_or(0),
            reason: None,
            category_name: None,
        })
    }
}
