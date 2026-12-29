use serde::{Deserialize, Serialize};

use crate::models::feed::normalize_https_url;

/// Raw response from `GET /x/v2/reply/main`.
#[derive(Debug, Deserialize)]
pub struct RawReplyMainData {
    #[serde(default)]
    pub cursor: Option<RawReplyCursor>,
    #[serde(default)]
    pub top_replies: Option<Vec<RawReplyItem>>,
    #[serde(default)]
    pub replies: Option<Vec<RawReplyItem>>,
}

#[derive(Debug, Deserialize)]
pub struct RawReplyCursor {
    #[serde(default)]
    pub next: i64,
    #[serde(default)]
    pub is_end: bool,
    #[serde(default)]
    pub all_count: u64,
}

/// Raw response from `GET /x/v2/reply/reply`.
#[derive(Debug, Deserialize)]
pub struct RawSubReplyData {
    #[serde(default)]
    pub page: Option<RawSubReplyPage>,
    #[serde(default)]
    pub replies: Option<Vec<RawReplyItem>>,
}

#[derive(Debug, Deserialize)]
pub struct RawSubReplyPage {
    #[serde(default)]
    pub count: u64,
}

#[derive(Debug, Deserialize)]
pub struct RawReplyItem {
    #[serde(default)]
    pub rpid: u64,
    #[serde(default)]
    pub mid: u64,
    #[serde(default)]
    pub like: u64,
    #[serde(default)]
    pub rcount: u64,
    #[serde(default)]
    pub ctime: i64,
    #[serde(default)]
    pub member: Option<RawReplyMember>,
    #[serde(default)]
    pub content: Option<RawReplyContent>,
    #[serde(default)]
    pub reply_control: Option<RawReplyControl>,
    #[serde(default)]
    pub replies: Option<Vec<RawReplyItem>>,
}

#[derive(Debug, Deserialize)]
pub struct RawReplyMember {
    #[serde(default)]
    pub mid: String,
    #[serde(default)]
    pub uname: String,
    #[serde(default)]
    pub avatar: String,
    #[serde(default)]
    pub level_info: Option<RawReplyLevel>,
}

#[derive(Debug, Deserialize)]
pub struct RawReplyLevel {
    #[serde(default)]
    pub current_level: u8,
}

#[derive(Debug, Deserialize)]
pub struct RawReplyContent {
    #[serde(default)]
    pub message: String,
}

#[derive(Debug, Deserialize)]
pub struct RawReplyControl {
    #[serde(default)]
    pub is_up_top: Option<bool>,
    #[serde(default)]
    pub time_desc: Option<String>,
}

/// Raw response from `POST /x/v2/reply/add`.
#[derive(Debug, Deserialize)]
pub struct RawAddReplyData {
    #[serde(default)]
    pub rpid: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommentItem {
    /// Serialized as string so 64-bit Bilibili reply IDs never lose precision in JS.
    pub rpid: String,
    pub mid: u64,
    pub uname: String,
    pub avatar: String,
    pub level: u8,
    pub message: String,
    pub like: u64,
    pub rcount: u64,
    pub ctime: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub time_desc: Option<String>,
    pub is_pinned: bool,
    pub sub_replies: Vec<CommentItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommentsResponse {
    pub bvid: String,
    pub aid: u64,
    pub sort: String,
    pub next_cursor: i64,
    pub is_end: bool,
    pub total_count: u64,
    pub can_post: bool,
    pub top_comments: Vec<CommentItem>,
    pub items: Vec<CommentItem>,
    pub source_endpoint: String,
    pub cached: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SubRepliesResponse {
    pub bvid: String,
    pub aid: u64,
    pub root: String,
    pub page: u32,
    pub page_size: u32,
    pub total_count: u64,
    pub items: Vec<CommentItem>,
    pub source_endpoint: String,
    pub cached: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PostCommentResponse {
    pub rpid: String,
    pub message: String,
}

impl RawReplyItem {
    pub fn into_comment(self, force_pinned: bool) -> CommentItem {
        let member = self.member.unwrap_or(RawReplyMember {
            mid: String::new(),
            uname: String::new(),
            avatar: String::new(),
            level_info: None,
        });
        let mid = if self.mid > 0 {
            self.mid
        } else {
            member.mid.parse::<u64>().unwrap_or(0)
        };
        let level = member.level_info.map(|l| l.current_level).unwrap_or(0);
        let message = self
            .content
            .map(|c| c.message.trim().to_string())
            .unwrap_or_default();
        let (is_up_top, time_desc) = match self.reply_control {
            Some(ctrl) => (
                ctrl.is_up_top.unwrap_or(false),
                ctrl.time_desc
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty()),
            ),
            None => (false, None),
        };
        let sub_replies = self
            .replies
            .unwrap_or_default()
            .into_iter()
            .map(|sub| sub.into_comment(false))
            .collect();

        CommentItem {
            rpid: self.rpid.to_string(),
            mid,
            uname: member.uname.trim().to_string(),
            avatar: normalize_https_url(&member.avatar),
            level,
            message,
            like: self.like,
            rcount: self.rcount,
            ctime: self.ctime,
            time_desc,
            is_pinned: force_pinned || is_up_top,
            sub_replies,
        }
    }
}
