use std::io::Read;
use std::sync::Arc;
use std::time::Duration;

use flate2::read::{DeflateDecoder, ZlibDecoder};
use reqwest::header::{HeaderMap, HeaderValue, COOKIE, RANGE, REFERER, USER_AGENT};
use serde::de::DeserializeOwned;

use crate::cookie::CookieManager;
use crate::error::AppError;

const DEFAULT_USER_AGENT: &str =
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/// Thin, compliant HTTP client wrapper for calling official Bilibili public APIs
/// and streaming approved media CDN responses with Range forwarding.
#[derive(Clone)]
pub struct BilibiliClient {
    http: reqwest::Client,
    raw_http: reqwest::Client,
    stream_http: reqwest::Client,
    base_url: String,
    cookies: Arc<CookieManager>,
}

fn decode_maybe_deflated_utf8(bytes: &[u8]) -> Result<String, AppError> {
    let trimmed = bytes.iter().position(|b| !b.is_ascii_whitespace());
    if let Some(pos) = trimmed {
        if bytes[pos] == b'<' {
            return String::from_utf8(bytes.to_vec())
                .map_err(|err| AppError::UpstreamError {
                    status: Some(200),
                    message: format!("解析弹幕 UTF-8 文本失败: {err}"),
                });
        }
    }

    // Bilibili sends raw RFC 1951 deflate bytes with `Content-Encoding: deflate`.
    let mut raw_deflate = String::new();
    if DeflateDecoder::new(bytes).read_to_string(&mut raw_deflate).is_ok()
        && raw_deflate.trim_start().starts_with('<')
    {
        return Ok(raw_deflate);
    }

    let mut zlib_deflate = String::new();
    if ZlibDecoder::new(bytes).read_to_string(&mut zlib_deflate).is_ok()
        && zlib_deflate.trim_start().starts_with('<')
    {
        return Ok(zlib_deflate);
    }

    String::from_utf8(bytes.to_vec()).map_err(|err| AppError::UpstreamError {
        status: Some(200),
        message: format!("解压 Bilibili 弹幕数据失败: {err}"),
    })
}

#[allow(dead_code)]
impl BilibiliClient {
    pub fn new(
        base_url: String,
        timeout: Duration,
        cookies: Arc<CookieManager>,
    ) -> Result<Self, AppError> {
        let mut default_headers = HeaderMap::new();
        default_headers.insert(USER_AGENT, HeaderValue::from_static(DEFAULT_USER_AGENT));
        default_headers.insert(REFERER, HeaderValue::from_static("https://www.bilibili.com/"));

        let http = reqwest::Client::builder()
            .default_headers(default_headers.clone())
            .timeout(timeout)
            .connect_timeout(timeout)
            .build()
            .map_err(|err| AppError::Internal(format!("初始化 HTTP 客户端失败: {err}")))?;

        // Separate client without automatic deflate decoding for endpoints returning raw RFC 1951 deflate.
        let raw_http = reqwest::Client::builder()
            .default_headers(default_headers.clone())
            .timeout(timeout)
            .connect_timeout(timeout)
            .no_deflate()
            .no_gzip()
            .no_brotli()
            .build()
            .map_err(|err| AppError::Internal(format!("初始化原始文本客户端失败: {err}")))?;

        // Media streaming client intentionally omits a short total-body timeout so long videos do not abort mid-stream.
        let stream_http = reqwest::Client::builder()
            .default_headers(default_headers)
            .connect_timeout(timeout)
            .read_timeout(Duration::from_secs(60))
            .build()
            .map_err(|err| AppError::Internal(format!("初始化流媒体客户端失败: {err}")))?;

        Ok(Self {
            http,
            raw_http,
            stream_http,
            base_url: base_url.trim_end_matches('/').to_string(),
            cookies,
        })
    }

    pub async fn get_json<T: DeserializeOwned>(
        &self,
        path: &str,
        query: &[(&str, &str)],
    ) -> Result<T, AppError> {
        let url = format!("{}/{}", self.base_url, path.trim_start_matches('/'));
        let mut req = self.http.get(&url).query(query);

        if let Some(cookie) = self.cookies.header_value().await {
            req = req.header(COOKIE, cookie);
        }

        let response = req.send().await.map_err(|err| {
            if err.is_timeout() {
                AppError::UpstreamTimeout
            } else {
                AppError::UpstreamError {
                    status: err.status().map(|s| s.as_u16()),
                    message: format!("无法连接上游接口: {err}"),
                }
            }
        })?;

        let status = response.status();
        if !status.is_success() {
            return Err(AppError::UpstreamError {
                status: Some(status.as_u16()),
                message: format!("Bilibili 上游接口返回 HTTP {}", status.as_u16()),
            });
        }

        response.json::<T>().await.map_err(|err| AppError::UpstreamError {
            status: Some(status.as_u16()),
            message: format!("解析 Bilibili 接口响应失败: {err}"),
        })
    }

    /// Fetches XML text, manually decoding raw RFC 1951 deflate or zlib deflate if compressed.
    pub async fn get_text(
        &self,
        path: &str,
        query: &[(&str, &str)],
    ) -> Result<String, AppError> {
        let url = format!("{}/{}", self.base_url, path.trim_start_matches('/'));
        let mut req = self.raw_http.get(&url).query(query);
        if let Some(cookie) = self.cookies.header_value().await {
            req = req.header(COOKIE, cookie);
        }

        let response = req.send().await.map_err(|err| {
            if err.is_timeout() {
                AppError::UpstreamTimeout
            } else {
                AppError::UpstreamError {
                    status: err.status().map(|s| s.as_u16()),
                    message: format!("无法连接上游接口: {err}"),
                }
            }
        })?;

        let status = response.status();
        if !status.is_success() {
            return Err(AppError::UpstreamError {
                status: Some(status.as_u16()),
                message: format!("Bilibili 上游接口返回 HTTP {}", status.as_u16()),
            });
        }

        let bytes = response.bytes().await.map_err(|err| AppError::UpstreamError {
            status: Some(status.as_u16()),
            message: format!("读取上游响应字节失败: {err}"),
        })?;

        decode_maybe_deflated_utf8(&bytes)
    }

    /// Sends a form-encoded POST request with server-side Cookie injection (used for authorized comment submission).
    pub async fn post_form<T: DeserializeOwned>(
        &self,
        path: &str,
        form: &[(&str, &str)],
    ) -> Result<T, AppError> {
        let url = format!("{}/{}", self.base_url, path.trim_start_matches('/'));
        let mut req = self
            .http
            .post(&url)
            .header("Origin", "https://www.bilibili.com")
            .form(form);

        if let Some(cookie) = self.cookies.header_value().await {
            req = req.header(COOKIE, cookie);
        }

        let response = req.send().await.map_err(|err| {
            if err.is_timeout() {
                AppError::UpstreamTimeout
            } else {
                AppError::UpstreamError {
                    status: err.status().map(|s| s.as_u16()),
                    message: format!("无法连接上游接口: {err}"),
                }
            }
        })?;

        let status = response.status();
        if !status.is_success() {
            return Err(AppError::UpstreamError {
                status: Some(status.as_u16()),
                message: format!("Bilibili 上游接口返回 HTTP {}", status.as_u16()),
            });
        }

        response.json::<T>().await.map_err(|err| AppError::UpstreamError {
            status: Some(status.as_u16()),
            message: format!("解析 Bilibili 接口响应失败: {err}"),
        })
    }

    /// Streams bytes from an already allowlisted media CDN URL without forwarding user Cookies.
    pub async fn get_media_stream(
        &self,
        url: &str,
        range_header: Option<&str>,
    ) -> Result<reqwest::Response, AppError> {
        let mut req = self.stream_http.get(url);
        if let Some(range) = range_header {
            req = req.header(RANGE, range);
        }

        req.send().await.map_err(|err| {
            if err.is_timeout() {
                AppError::UpstreamTimeout
            } else {
                AppError::UpstreamError {
                    status: err.status().map(|s| s.as_u16()),
                    message: format!("无法连接视频流地址: {err}"),
                }
            }
        })
    }
}
