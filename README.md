# Nekorabli

使用 **Rust (Axum)** 与 **React (TypeScript + Vite + Tailwind CSS + dash.js)** 构建的第三方 Bilibili 极简客户端，已提供 **Web 端**与 **Android 独立 APK**。

> 本项目是独立的第三方学习与自用客户端，不托管视频内容、不建立独立视频平台，也与 Bilibili 官方无隶属关系。

## 当前进度：全部阶段已完成 + DASH / Android APK 升级

- **第一阶段**：前后端模块化结构、Rust 代理层骨架与极简响应式首页 UI
- **第二阶段**：接入 Bilibili 官方推荐流、热门榜单与 11 个分区榜单
- **第三阶段**：多类型搜索（视频 / UP 主 / 用户 / 番剧）与 UP 主主页
- **第四阶段**：BV 视频详情、多 P 选集、720P/360P MP4 `Range` 流代理与自定义 HTML5 播放器
- **第五阶段**：评论（热度/最新排序、游标分页、置顶、楼中楼、授权 Cookie 发言）与原始 RFC 1951 deflate 同步弹幕
- **第六阶段**：本地浏览历史（`#/history`）、本地收藏夹（`#/favorites`）、稍后观看（`#/watch-later`）、偏好设置与 JSON 备份（`#/settings`）、深色模式与移动端适配
- **DASH (`dash.js`) 升级**：
  - 后端新增 `GET /api/video/mpd?bvid=&cid=&qn=`（标准 MPEG-DASH MPD XML）与 `GET /api/video/dash-stream`（`Range 206` 白名单代理）
  - `GET /api/video/{bvid}/playurl` 支持 `mode=auto|dash|mp4`：智能模式下匿名不误降级（保留 720P MP4），配置本人授权 Cookie 后自动启用 `dash.js` 播放官方 1080P/4K DASH
  - 前端集成 `dash.js`（可在播放器条与设置页随时切换协议：智能 / DASH / MP4）
- **Android 独立 APK**：
  - 位于 `android/`，通过 `./android/build_apk.sh` 使用 Android SDK 35 编译签名生成 `Nekorabli.apk`
  - 内置纯 Java 本地环回代理（`LocalProxyServer.java`），**手机安装即用，无需电脑或额外服务器**
  - 支持全屏横屏播放、返回键导航、推荐流/搜索/UP 主/视频/MP4+DASH 播放/评论/同步弹幕

## 本地运行

### 1. 启动 Rust 后端（默认 `127.0.0.1:3001`）

```bash
cd backend
cp .env.example .env   # 可选
cargo run
```

运行测试与检查：

```bash
cd backend
cargo test
cargo clippy --all-targets -- -D warnings
```

### 2. 启动 React 前端（默认 `localhost:5173`，自动代理 `/api`）

```bash
cd frontend
npm install
npm run dev
```

检查与构建：

```bash
cd frontend
npm run lint
npm run build
```

## 开发阶段路线

1. **第一阶段（已完成）**：项目结构、Rust 后端骨架、React 首页 UI
2. **第二阶段（已完成）**：首页推荐、热门与分区榜单 API
3. **第三阶段（已完成）**：搜索与 UP 主主页
4. **第四阶段（已完成）**：BV 视频详情与真实视频播放
5. **第五阶段（已完成）**：评论和弹幕
6. **第六阶段（已完成）**：本地收藏、历史记录、稍后观看、播放设置、深色模式与移动端适配
