# Nekorabli API 接口说明与规范

本项目遵循以下原则：

- 优先调用 Bilibili 官方公开接口，明确记录来源、参数与权限要求。
- 所有请求经由 Rust 代理后端（或 Android 客户端内置本地代理）转发，前端不接触敏感 Cookie。
- 视频流代理严格校验域名白名单（`*.bilivideo.com`、`*.bilivideo.cn`、`*.akamaized.net`、`*.hdslb.com`、`*.biliapi.net`），不接收任意外部 URL，避免 SSRF 与开放代理风险。
- 不得伪造接口返回数据；遇到风控或权限限制时如实说明原因。

## 已实现本地代理接口

| 方法与路径 | 说明 | 是否需要登录 |
| --- | --- | --- |
| `GET /api/health` | 返回服务状态（`nekorabli-backend` / `nekorabli-android`）、当前阶段（`6`）、`features.dash_playback` 等开关及 `cookie_configured` | 否 |
| `GET /api/feed` | 首页推荐、热门与 11 个分区榜单 | 视上游风控而定 |
| `GET /api/search` | 视频 / UP 主 / 用户 / 番剧搜索，支持排序与分页 | 否（部分番剧受地区限制） |
| `GET /api/up/{mid}` | UP 主主页资料与统计 | 否 |
| `GET /api/up/{mid}/videos` | UP 主投稿视频（匿名受限时透明回退公开合集并标注 `is_partial: true`） | 全量投稿需授权 |
| `GET /api/video/{bvid}` | 视频详情、分 P、UP 主信息、统计、简介与 `aid` | 主接口匿名 `412` 时自动汇总官方公开接口 |
| `GET /api/video/{bvid}/related` | 相关推荐视频（最多 20 条） | 否 |
| `GET /api/video/{bvid}/playurl?cid=&qn=&mode=auto\|dash\|mp4` | 解析可播放地址与协议（`auto` 匿名优选 720P MP4，授权后优选 DASH 1080P+） | 1080P+ 需本人账号 Cookie |
| `GET /api/video/mpd?bvid=&cid=&qn=` | 生成标准 MPEG-DASH MPD XML 清单供 `dash.js` 加载 | 否 |
| `GET /api/video/dash-stream?bvid=&cid=&kind=video\|audio&id=&qn=` | 转发 `Range` 请求并流式透传 DASH 音视频轨 | 否 |
| `GET /api/video/stream?bvid=&cid=&qn=` | 转发 `Range` 请求并流式透传 MP4 视频 | 否 |
| `GET /api/video/{bvid}/comments?sort=hot\|new&next=&ps=` | 获取视频评论（支持热度/最新排序、游标分页与置顶评论） | 否 |
| `GET /api/video/{bvid}/comments/{root}/replies?page=&page_size=` | 获取指定评论的楼中楼回复（支持分页） | 否 |
| `POST /api/video/{bvid}/comments` | 发表评论或回复（需服务端配置 `SESSDATA` 与 `bili_jct`） | **是**（匿名返回 `HTTP 401 AUTH_REQUIRED`） |
| `GET /api/video/{bvid}/danmaku?cid=` | 获取指定分 P 的弹幕列表（已按时间升序排列） | 否 |

## 阶段 5 对接的 Bilibili 官方接口与匿名实测结果

| 本地接口 | Bilibili 官方接口 | 参数与备注 | 实测结果（本机匿名环境） |
| --- | --- | --- | --- |
| `GET /api/video/{bvid}/comments` | `GET /x/v2/reply/main` | `type=1`, `oid={aid}`, `mode=3(热门)\|2(最新)`, `next`（游标）, `ps` | `200 / code=0 OK`（含置顶评论与 `all_count`；`wbi/main` 匿名返回 `-403`，旧 `/x/v2/reply?sort=0` 返回空列表） |
| `GET /api/video/{bvid}/comments/{root}/replies` | `GET /x/v2/reply/reply` | `type=1`, `oid={aid}`, `root={rpid}`, `pn`, `ps` | `200 / code=0 OK` |
| `POST /api/video/{bvid}/comments` | `POST /x/v2/reply/add` | `type=1`, `oid`, `message`, `csrf=bili_jct`（及可选 `root`/`parent`） | 未配置 Cookie 时后端直接返回 `401 AUTH_REQUIRED` |
| `GET /api/video/{bvid}/danmaku` | `GET /x/v1/dm/list.so` | `oid={cid}`（上游以原始 RFC 1951 deflate 压缩返回，已通过 `flate2::read::DeflateDecoder` 解压） | `200 / XML`（实测 `BV1aMScz8Ej4` 返回 155 条真实弹幕） |

- **精度保护**：`rpid`（评论 ID）在接口 JSON 中统一序列化为字符串，避免 JavaScript 64 位整数精度丢失。

## 阶段 6 本地存储键与备份规范（浏览器 `localStorage`）

所有个人数据与偏好均保存在用户本地浏览器，绝不写入服务端数据库，也不包含任何敏感 Cookie：

| 存储键 | 用途 |
| --- | --- |
| `nekobili-history` | 本地浏览历史（最多保留 200 条，含分 P 与时间戳） |
| `nekobili-watch-later` | 稍后观看队列 |
| `nekobili-favorite-folders` | 自定义收藏夹列表（始终保留 `default` 默认收藏夹） |
| `nekobili-favorites` | 本地收藏的视频条目（关联 `folderId`） |
| `nekobili-playback-settings` | 默认清晰度（`64`/`16`）、默认倍速、自动续播与自动播放开关 |
| `nekobili-theme` | 主题偏好（`system` / `light` / `dark`） |

`#/settings` 支持导出与导入 `version: 1` 的 JSON 备份文件，包含上述历史、稍后观看、收藏夹、收藏内容与默认播放设置。
