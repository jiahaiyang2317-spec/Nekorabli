use axum::http::{header, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::Serialize;
use thiserror::Error;

#[derive(Debug, Serialize)]
pub struct ErrorEnvelope {
    pub error: ErrorBody,
}

#[derive(Debug, Serialize)]
pub struct ErrorBody {
    pub code: &'static str,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stage: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub endpoint: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub upstream_status: Option<u16>,
}

#[derive(Debug, Error)]
#[allow(dead_code)]
pub enum AppError {
    #[error("{message}")]
    NotImplemented {
        stage: u8,
        endpoint: &'static str,
        message: String,
    },

    #[error("请求过于频繁，请 {retry_after_secs} 秒后重试")]
    RateLimited { retry_after_secs: u64 },

    #[error("上游 Bilibili 接口请求超时")]
    UpstreamTimeout,

    #[error("上游 Bilibili 接口错误: {message}")]
    UpstreamError {
        status: Option<u16>,
        message: String,
    },

    #[error("请求参数错误: {0}")]
    BadRequest(String),

    #[error("需要登录授权: {0}")]
    Unauthorized(String),

    #[error("内部服务错误: {0}")]
    Internal(String),
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        match self {
            AppError::NotImplemented {
                stage,
                endpoint,
                message,
            } => (
                StatusCode::NOT_IMPLEMENTED,
                Json(ErrorEnvelope {
                    error: ErrorBody {
                        code: "NOT_IMPLEMENTED",
                        message,
                        stage: Some(stage),
                        endpoint: Some(endpoint),
                        upstream_status: None,
                    },
                }),
            )
                .into_response(),

            AppError::RateLimited { retry_after_secs } => {
                let mut res = (
                    StatusCode::TOO_MANY_REQUESTS,
                    Json(ErrorEnvelope {
                        error: ErrorBody {
                            code: "RATE_LIMITED",
                            message: format!("请求过于频繁，请 {retry_after_secs} 秒后重试"),
                            stage: None,
                            endpoint: None,
                            upstream_status: None,
                        },
                    }),
                )
                    .into_response();

                if let Ok(value) = HeaderValue::from_str(&retry_after_secs.to_string()) {
                    res.headers_mut().insert(header::RETRY_AFTER, value);
                }
                res
            }

            AppError::UpstreamTimeout => (
                StatusCode::GATEWAY_TIMEOUT,
                Json(ErrorEnvelope {
                    error: ErrorBody {
                        code: "UPSTREAM_TIMEOUT",
                        message: "请求 Bilibili 上游接口超时，请稍后重试".to_string(),
                        stage: None,
                        endpoint: None,
                        upstream_status: None,
                    },
                }),
            )
                .into_response(),

            AppError::UpstreamError { status, message } => (
                StatusCode::BAD_GATEWAY,
                Json(ErrorEnvelope {
                    error: ErrorBody {
                        code: "UPSTREAM_ERROR",
                        message,
                        stage: None,
                        endpoint: None,
                        upstream_status: status,
                    },
                }),
            )
                .into_response(),

            AppError::BadRequest(message) => (
                StatusCode::BAD_REQUEST,
                Json(ErrorEnvelope {
                    error: ErrorBody {
                        code: "BAD_REQUEST",
                        message,
                        stage: None,
                        endpoint: None,
                        upstream_status: None,
                    },
                }),
            )
                .into_response(),

            AppError::Unauthorized(message) => (
                StatusCode::UNAUTHORIZED,
                Json(ErrorEnvelope {
                    error: ErrorBody {
                        code: "AUTH_REQUIRED",
                        message,
                        stage: None,
                        endpoint: None,
                        upstream_status: None,
                    },
                }),
            )
                .into_response(),

            AppError::Internal(message) => (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(ErrorEnvelope {
                    error: ErrorBody {
                        code: "INTERNAL_ERROR",
                        message,
                        stage: None,
                        endpoint: None,
                        upstream_status: None,
                    },
                }),
            )
                .into_response(),
        }
    }
}
