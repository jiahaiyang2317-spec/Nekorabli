use serde::{Deserialize, Serialize};

use crate::models::feed::normalize_https_url;

/// Raw response from `GET /x/web-interface/view`.
#[derive(Debug, Deserialize)]
pub struct RawViewData {
    #[serde(default)]
    pub bvid: String,
    #[serde(default)]
    pub aid: u64,
    #[serde(default)]
    pub cid: u64,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub pic: String,
    #[serde(default)]
    pub desc: String,
    #[serde(default)]
    pub tname: Option<String>,
    #[serde(default)]
    pub pubdate: i64,
    #[serde(default)]
    pub duration: u64,
    #[serde(default)]
    pub owner: Option<RawViewOwner>,
    #[serde(default)]
    pub stat: Option<RawViewStat>,
    #[serde(default)]
    pub pages: Option<Vec<RawPageItem>>,
}

#[derive(Debug, Deserialize)]
pub struct RawViewOwner {
    #[serde(default)]
    pub mid: u64,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub face: String,
}

#[derive(Debug, Deserialize)]
pub struct RawViewStat {
    #[serde(default)]
    pub view: u64,
    #[serde(default)]
    pub danmaku: u64,
    #[serde(default)]
    pub reply: Option<u64>,
    #[serde(default)]
    pub favorite: Option<u64>,
    #[serde(default)]
    pub coin: Option<u64>,
    #[serde(default)]
    pub share: Option<u64>,
    #[serde(default)]
    pub like: Option<u64>,
}

/// Raw item from `GET /x/player/pagelist`.
#[derive(Debug, Deserialize)]
pub struct RawPageItem {
    #[serde(default)]
    pub cid: u64,
    #[serde(default)]
    pub page: u32,
    #[serde(default)]
    pub part: String,
    #[serde(default)]
    pub duration: u64,
    #[serde(default)]
    pub first_frame: Option<String>,
}

/// Raw response from `GET /x/player/playurl`.
#[derive(Debug, Deserialize)]
pub struct RawPlayurlData {
    #[serde(default)]
    pub quality: u32,
    #[serde(default)]
    pub accept_quality: Option<Vec<u32>>,
    #[serde(default)]
    pub accept_description: Option<Vec<String>>,
    #[serde(default)]
    pub durl: Option<Vec<RawDurlItem>>,
    #[serde(default)]
    pub dash: Option<RawDashData>,
}

#[derive(Debug, Deserialize)]
pub struct RawDashData {
    #[serde(default)]
    pub duration: u64,
    #[serde(default)]
    pub video: Option<Vec<RawDashStream>>,
    #[serde(default)]
    pub audio: Option<Vec<RawDashStream>>,
}

#[derive(Debug, Deserialize, Clone)]
pub struct RawDashStream {
    #[serde(default)]
    pub id: u32,
    #[serde(default)]
    pub base_url: String,
    #[serde(default)]
    pub backup_url: Option<Vec<String>>,
    #[serde(default)]
    pub bandwidth: u64,
    #[serde(default)]
    pub mime_type: String,
    #[serde(default)]
    pub codecs: String,
    #[serde(default)]
    pub width: Option<u32>,
    #[serde(default)]
    pub height: Option<u32>,
    #[serde(default)]
    pub frame_rate: Option<String>,
    #[serde(default)]
    pub segment_base: Option<RawSegmentBase>,
}

#[derive(Debug, Deserialize, Clone)]
pub struct RawSegmentBase {
    #[serde(default)]
    pub initialization: String,
    #[serde(default)]
    pub index_range: String,
}

#[derive(Debug, Deserialize)]
pub struct RawDurlItem {
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub size: u64,
    #[serde(default)]
    pub length: u64,
    #[serde(default)]
    pub backup_url: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DashTrack {
    pub id: u32,
    pub url: String,
    pub bandwidth: u64,
    pub mime_type: String,
    pub codecs: String,
    pub width: u32,
    pub height: u32,
    pub frame_rate: String,
    pub initialization: String,
    pub index_range: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VideoPage {
    pub cid: u64,
    pub page: u32,
    pub part: String,
    pub duration_secs: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub first_frame: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VideoAuthor {
    pub mid: u64,
    pub name: String,
    pub face: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sign: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub follower: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub level: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub official_title: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VideoStats {
    pub view: u64,
    pub danmaku: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reply: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub favorite: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub coin: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub share: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub like: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VideoDetailResponse {
    pub bvid: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub aid: Option<u64>,
    pub cid: u64,
    pub title: String,
    pub cover: String,
    pub desc: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub category_name: Option<String>,
    pub published_at: i64,
    pub duration_secs: u64,
    pub author: VideoAuthor,
    pub stat: VideoStats,
    pub pages: Vec<VideoPage>,
    pub metadata_source: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notice: Option<String>,
    pub cached: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct QualityOption {
    pub qn: u32,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlayurlResponse {
    pub bvid: String,
    pub cid: u64,
    pub format: String,
    pub current_qn: u32,
    pub qualities: Vec<QualityOption>,
    pub stream_url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mpd_url: Option<String>,
    pub dash_available: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub codecs: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    pub duration_ms: u64,
    pub size_bytes: u64,
    pub source_endpoint: String,
    pub cached: bool,
}

impl RawPageItem {
    pub fn into_page(self) -> VideoPage {
        VideoPage {
            cid: self.cid,
            page: self.page,
            part: self.part.trim().to_string(),
            duration_secs: self.duration,
            first_frame: self
                .first_frame
                .as_deref()
                .map(normalize_https_url)
                .filter(|s| !s.is_empty()),
        }
    }
}

pub fn quality_label(qn: u32) -> &'static str {
    match qn {
        127 => "8K 超高清",
        120 => "4K 超清",
        116 => "1080P 60帧",
        112 => "1080P 高码率",
        80 => "1080P 高清",
        74 => "720P 60帧",
        64 => "720P 高清",
        32 => "480P 清晰",
        16 => "360P 流畅",
        _ => "标准画质",
    }
}

fn xml_escape(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

/// Builds a standard ISO/IEC 23009-1 MPEG-DASH MPD referencing our allowlisted local stream proxy.
pub fn build_mpd_xml(
    bvid: &str,
    cid: u64,
    duration_secs: u64,
    video_tracks: &[DashTrack],
    audio_tracks: &[DashTrack],
    selected_qn: u32,
) -> String {
    let mut xml = String::new();
    let dur = format!("PT{}S", duration_secs.max(1));
    xml.push_str(r#"<?xml version="1.0" encoding="UTF-8"?>"#);
    xml.push('\n');
    xml.push_str(&format!(
        r#"<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" type="static" mediaPresentationDuration="{dur}" minBufferTime="PT2S" profiles="urn:mpeg:dash:profile:isoff-on-demand:2011">"#
    ));
    xml.push('\n');
    xml.push_str(&format!(r#"  <Period id="0" duration="{dur}">"#));
    xml.push('\n');

    if !video_tracks.is_empty() {
        xml.push_str(r#"    <AdaptationSet id="video" contentType="video" segmentAlignment="true" startWithSAP="1">"#);
        xml.push('\n');
        for track in video_tracks {
            let url = format!(
                "/api/video/dash-stream?bvid={}&cid={}&kind=video&id={}&qn={}",
                xml_escape(bvid),
                cid,
                track.id,
                selected_qn
            );
            let frame_attr = if !track.frame_rate.is_empty() {
                format!(r#" frameRate="{}""#, xml_escape(&track.frame_rate))
            } else {
                String::new()
            };
            xml.push_str(&format!(
                r#"      <Representation id="v-{id}" mimeType="{mime}" codecs="{codecs}" width="{w}" height="{h}"{frame} bandwidth="{bw}">"#,
                id = track.id,
                mime = xml_escape(&track.mime_type),
                codecs = xml_escape(&track.codecs),
                w = track.width,
                h = track.height,
                frame = frame_attr,
                bw = track.bandwidth,
            ));
            xml.push('\n');
            xml.push_str(&format!("        <BaseURL>{}</BaseURL>\n", xml_escape(&url)));
            if !track.index_range.is_empty() {
                xml.push_str(&format!(
                    r#"        <SegmentBase indexRange="{}">"#,
                    xml_escape(&track.index_range)
                ));
                xml.push('\n');
                if !track.initialization.is_empty() {
                    xml.push_str(&format!(
                        r#"          <Initialization range="{}"/>"#,
                        xml_escape(&track.initialization)
                    ));
                    xml.push('\n');
                }
                xml.push_str("        </SegmentBase>\n");
            }
            xml.push_str("      </Representation>\n");
        }
        xml.push_str("    </AdaptationSet>\n");
    }

    if !audio_tracks.is_empty() {
        xml.push_str(r#"    <AdaptationSet id="audio" contentType="audio" segmentAlignment="true" startWithSAP="1">"#);
        xml.push('\n');
        for track in audio_tracks {
            let url = format!(
                "/api/video/dash-stream?bvid={}&cid={}&kind=audio&id={}&qn={}",
                xml_escape(bvid),
                cid,
                track.id,
                selected_qn
            );
            xml.push_str(&format!(
                r#"      <Representation id="a-{id}" mimeType="{mime}" codecs="{codecs}" bandwidth="{bw}">"#,
                id = track.id,
                mime = xml_escape(&track.mime_type),
                codecs = xml_escape(&track.codecs),
                bw = track.bandwidth,
            ));
            xml.push('\n');
            xml.push_str(&format!("        <BaseURL>{}</BaseURL>\n", xml_escape(&url)));
            if !track.index_range.is_empty() {
                xml.push_str(&format!(
                    r#"        <SegmentBase indexRange="{}">"#,
                    xml_escape(&track.index_range)
                ));
                xml.push('\n');
                if !track.initialization.is_empty() {
                    xml.push_str(&format!(
                        r#"          <Initialization range="{}"/>"#,
                        xml_escape(&track.initialization)
                    ));
                    xml.push('\n');
                }
                xml.push_str("        </SegmentBase>\n");
            }
            xml.push_str("      </Representation>\n");
        }
        xml.push_str("    </AdaptationSet>\n");
    }

    xml.push_str("  </Period>\n</MPD>\n");
    xml
}

/// Validates that a Bilibili stream host is on an approved media CDN domain
/// to prevent open-proxy / SSRF abuse.
pub fn is_allowed_media_host(url_str: &str) -> bool {
    let parsed = match reqwest::Url::parse(url_str) {
        Ok(u) => u,
        Err(_) => return false,
    };
    if parsed.scheme() != "https" && parsed.scheme() != "http" {
        return false;
    }
    let host = match parsed.host_str() {
        Some(h) => h.to_ascii_lowercase(),
        None => return false,
    };

    // Allow local loopback explicitly only in unit tests? Keep production allowlist strict.
    let allowed_suffixes = [
        ".bilivideo.com",
        ".bilivideo.cn",
        ".akamaized.net",
        ".hdslb.com",
        ".biliapi.net",
    ];
    allowed_suffixes.iter().any(|suffix| host.ends_with(suffix))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allowlists_bilibili_media_cdns_only() {
        assert!(is_allowed_media_host(
            "https://upos-sz-mirrorcosov.bilivideo.com/upgcxcode/12/34/file.mp4"
        ));
        assert!(is_allowed_media_host(
            "https://upos-hz-mirrorakam.akamaized.net/upgcxcode/12/34/file.mp4"
        ));
        assert!(!is_allowed_media_host("http://127.0.0.1:3001/api/health"));
        assert!(!is_allowed_media_host("https://evil.example.com/fake.mp4"));
        assert!(!is_allowed_media_host("https://bilivideo.com.evil.org/x.mp4"));
        assert!(!is_allowed_media_host("file:///etc/passwd"));
    }

    #[test]
    fn builds_valid_mpd_xml() {
        let videos = vec![DashTrack {
            id: 80,
            url: "https://upos-sz-mirrorcosov.bilivideo.com/v.m4s".to_string(),
            bandwidth: 1200000,
            mime_type: "video/mp4".to_string(),
            codecs: "avc1.640033".to_string(),
            width: 1920,
            height: 1080,
            frame_rate: "30.000".to_string(),
            initialization: "0-916".to_string(),
            index_range: "917-7148".to_string(),
        }];
        let audios = vec![DashTrack {
            id: 30280,
            url: "https://upos-sz-mirrorcosov.bilivideo.com/a.m4s".to_string(),
            bandwidth: 128000,
            mime_type: "audio/mp4".to_string(),
            codecs: "mp4a.40.2".to_string(),
            width: 0,
            height: 0,
            frame_rate: String::new(),
            initialization: "0-836".to_string(),
            index_range: "837-7044".to_string(),
        }];
        let mpd = build_mpd_xml("BV1aMScz8Ej4", 44644762111, 120, &videos, &audios, 80);
        assert!(mpd.contains(r#"mediaPresentationDuration="PT120S""#));
        assert!(mpd.contains(r#"contentType="video""#));
        assert!(mpd.contains(r#"contentType="audio""#));
        assert!(mpd.contains("/api/video/dash-stream?bvid=BV1aMScz8Ej4&amp;cid=44644762111&amp;kind=video&amp;id=80&amp;qn=80"));
        assert!(mpd.contains(r#"Initialization range="0-916""#));
    }
}
