package app.nekorabli.client;

import android.content.SharedPreferences;
import android.content.res.AssetManager;
import android.webkit.WebResourceResponse;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URI;
import java.net.URL;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.GZIPInputStream;
import java.util.zip.Inflater;
import java.util.zip.InflaterInputStream;

public class LocalProxyServer {
    private static final String BILI_API = "https://api.bilibili.com";
    private static final String UA =
            "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";
    private static final String REFERER = "https://www.bilibili.com/";
    private static final String[] ALLOWED_MEDIA_SUFFIXES = {
            ".bilivideo.com",
            ".bilivideo.cn",
            ".akamaized.net",
            ".hdslb.com",
            ".biliapi.net"
    };

    private static final Pattern BVID_PATTERN = Pattern.compile("^BV[0-9A-Za-z]{10}$");
    private static final Pattern DM_PATTERN = Pattern.compile("<d\\s+p=\"([^\"]*)\">([^<]*)</d>");
    private static final Pattern TAG_PATTERN = Pattern.compile("<[^>]+>");

    private final AssetManager assets;
    private final SharedPreferences prefs;
    private final long startedAtMs = System.currentTimeMillis();
    private final Map<String, CacheEntry> cache = new ConcurrentHashMap<>();
    private final Map<String, String> mp4UrlCache = new ConcurrentHashMap<>();
    private final Map<String, JSONObject> dashCache = new ConcurrentHashMap<>();
    private ExecutorService pool;
    private ServerSocket serverSocket;
    private volatile boolean running;

    private static class CacheEntry {
        final String json;
        final long expiresAtMs;

        CacheEntry(String json, long ttlMs) {
            this.json = json;
            this.expiresAtMs = System.currentTimeMillis() + ttlMs;
        }
    }

    public LocalProxyServer(AssetManager assets, SharedPreferences prefs) {
        this.assets = assets;
        this.prefs = prefs;
    }

    public int start() throws IOException {
        serverSocket = new ServerSocket(0, 64, InetAddress.getLoopbackAddress());
        running = true;
        pool = Executors.newCachedThreadPool();
        final int port = serverSocket.getLocalPort();
        pool.execute(() -> {
            while (running) {
                try {
                    final Socket socket = serverSocket.accept();
                    pool.execute(() -> handleClient(socket));
                } catch (IOException ignored) {
                    if (!running) break;
                }
            }
        });
        return port;
    }

    public void stop() {
        running = false;
        if (serverSocket != null) {
            try {
                serverSocket.close();
            } catch (IOException ignored) {
            }
        }
        if (pool != null) {
            pool.shutdownNow();
        }
    }

    /**
     * Serves static assets, JSON/XML APIs, and Range 206 media streams directly inside
     * WebViewClient.shouldInterceptRequest on https://nekorabli.local/ without needing any
     * loopback TCP socket or cleartext HTTP permission.
     */
    public WebResourceResponse interceptRequest(
            String method,
            String path,
            String rawQuery,
            Map<String, String> rawReqHeaders
    ) {
        Map<String, String> reqHeaders = new HashMap<>();
        if (rawReqHeaders != null) {
            for (Map.Entry<String, String> e : rawReqHeaders.entrySet()) {
                if (e.getKey() != null && e.getValue() != null) {
                    reqHeaders.put(e.getKey().toLowerCase(Locale.ROOT), e.getValue());
                }
            }
        }

        String safeMethod = method == null ? "GET" : method.toUpperCase(Locale.ROOT);
        if ("OPTIONS".equals(safeMethod)) {
            Map<String, String> hdrs = new HashMap<>();
            hdrs.put("Access-Control-Allow-Origin", "*");
            hdrs.put("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
            hdrs.put("Access-Control-Allow-Headers", "Content-Type, Accept, Range");
            return new WebResourceResponse("text/plain", "UTF-8", 204, "No Content", hdrs, new ByteArrayInputStream(new byte[0]));
        }

        String cleanPath = (path == null || path.isEmpty()) ? "/" : path;
        if (!cleanPath.startsWith("/api/")) {
            return serveAssetWebResponse(cleanPath);
        }

        Map<String, String> query = parseQuery(rawQuery == null ? "" : rawQuery);
        try {
            if ("/api/video/stream".equals(cleanPath)) {
                return interceptStreamMp4(query, reqHeaders);
            }
            if ("/api/video/dash-stream".equals(cleanPath)) {
                return interceptDashStream(query, reqHeaders);
            }
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            handleApi(safeMethod, cleanPath, query, reqHeaders, baos);
            return parseHttpToWebResourceResponse(baos.toByteArray());
        } catch (Exception e) {
            return jsonErrorWebResponse(502, "UPSTREAM_ERROR",
                    "请求上游接口失败: " + (e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage()));
        }
    }

    private WebResourceResponse serveAssetWebResponse(String path) {
        String clean = path;
        if (clean.isEmpty() || "/".equals(clean)) clean = "/index.html";
        if (clean.contains("..")) {
            return jsonErrorWebResponse(400, "BAD_REQUEST", "Invalid path");
        }
        String assetPath = "web" + clean;
        InputStream stream;
        String resolvedPath = clean;
        try {
            stream = assets.open(assetPath);
        } catch (IOException e) {
            try {
                stream = assets.open("web/index.html");
                resolvedPath = "/index.html";
            } catch (IOException ex) {
                Map<String, String> hdrs = new HashMap<>();
                hdrs.put("Access-Control-Allow-Origin", "*");
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", hdrs,
                        new ByteArrayInputStream("Asset not found".getBytes(StandardCharsets.UTF_8)));
            }
        }
        String mime = guessPureMime(resolvedPath);
        String encoding = isTextMime(mime) ? "UTF-8" : null;
        Map<String, String> hdrs = new HashMap<>();
        hdrs.put("Access-Control-Allow-Origin", "*");
        hdrs.put("Cache-Control", resolvedPath.endsWith(".html") ? "no-store" : "public, max-age=300");
        return new WebResourceResponse(mime, encoding, 200, "OK", hdrs, stream);
    }

    private WebResourceResponse interceptStreamMp4(Map<String, String> query, Map<String, String> reqHeaders) throws Exception {
        String bvid = query.getOrDefault("bvid", "");
        long cid = parseLong(query.get("cid"), 0);
        int qn = (int) parseLong(query.get("qn"), 64);
        String key = bvid + ":" + cid + ":" + qn;
        String url = mp4UrlCache.get(key);
        if (url == null) {
            resolveMp4(bvid, cid, qn);
            url = mp4UrlCache.get(key);
        }
        if (url == null || !isAllowedMediaHost(url)) {
            return jsonErrorWebResponse(400, "BAD_REQUEST", "无效的视频流地址");
        }
        return openMediaWebResponse(url, reqHeaders.get("range"));
    }

    private WebResourceResponse interceptDashStream(Map<String, String> query, Map<String, String> reqHeaders) throws Exception {
        String bvid = query.getOrDefault("bvid", "");
        long cid = parseLong(query.get("cid"), 0);
        int qn = (int) parseLong(query.get("qn"), 80);
        int id = (int) parseLong(query.get("id"), 0);
        String kind = query.getOrDefault("kind", "");
        JSONObject dash = resolveDash(bvid, cid, qn);
        if (dash == null) {
            return jsonErrorWebResponse(404, "NOT_FOUND", "DASH 轨道不存在");
        }
        JSONArray arr = "audio".equals(kind) ? dash.optJSONArray("audio") : dash.optJSONArray("video");
        String url = "";
        if (arr != null) {
            for (int i = 0; i < arr.length(); i++) {
                JSONObject t = arr.optJSONObject(i);
                if (t != null && t.optInt("id") == id) {
                    url = t.optString("url", "");
                    break;
                }
            }
        }
        if (url.isEmpty() || !isAllowedMediaHost(url)) {
            return jsonErrorWebResponse(400, "BAD_REQUEST", "无效的 DASH 轨道域名");
        }
        return openMediaWebResponse(url, reqHeaders.get("range"));
    }

    private WebResourceResponse openMediaWebResponse(String mediaUrl, String range) throws IOException {
        final HttpURLConnection conn = (HttpURLConnection) new URL(mediaUrl).openConnection();
        conn.setRequestMethod("GET");
        conn.setConnectTimeout(10000);
        conn.setReadTimeout(20000);
        conn.setRequestProperty("User-Agent", UA);
        conn.setRequestProperty("Referer", REFERER);
        if (range != null && !range.isEmpty()) {
            conn.setRequestProperty("Range", range);
        }
        int code = conn.getResponseCode();
        String reason = code == 206 ? "Partial Content" : (code >= 400 ? "Error" : "OK");
        String rawCt = conn.getContentType();
        String mime = rawCt == null ? "video/mp4" : rawCt.split(";")[0].trim();

        Map<String, String> hdrs = new HashMap<>();
        hdrs.put("Accept-Ranges", "bytes");
        hdrs.put("Access-Control-Allow-Origin", "*");
        String contentRange = conn.getHeaderField("Content-Range");
        if (contentRange != null && !contentRange.isEmpty()) {
            hdrs.put("Content-Range", contentRange);
        }
        long contentLength = conn.getContentLengthLong();
        if (contentLength >= 0) {
            hdrs.put("Content-Length", String.valueOf(contentLength));
        }
        InputStream raw = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
        if (raw == null) {
            raw = new ByteArrayInputStream(new byte[0]);
            conn.disconnect();
            return new WebResourceResponse(mime, null, code, reason, hdrs, raw);
        }
        InputStream wrapped = new FilterInputStream(raw) {
            @Override
            public void close() throws IOException {
                try {
                    super.close();
                } finally {
                    conn.disconnect();
                }
            }
        };
        return new WebResourceResponse(mime, null, code, reason, hdrs, wrapped);
    }

    private WebResourceResponse parseHttpToWebResourceResponse(byte[] raw) {
        int sep = -1;
        for (int i = 0; i < raw.length - 3; i++) {
            if (raw[i] == '\r' && raw[i + 1] == '\n' && raw[i + 2] == '\r' && raw[i + 3] == '\n') {
                sep = i;
                break;
            }
        }
        if (sep < 0) {
            return jsonErrorWebResponse(502, "INTERNAL_ERROR", "Invalid internal proxy response");
        }
        String headerText = new String(raw, 0, sep, StandardCharsets.ISO_8859_1);
        byte[] body = new byte[raw.length - sep - 4];
        System.arraycopy(raw, sep + 4, body, 0, body.length);

        String[] lines = headerText.split("\r\n");
        int status = 200;
        String reason = "OK";
        if (lines.length > 0) {
            String[] statusParts = lines[0].split(" ", 3);
            if (statusParts.length >= 2) {
                try {
                    status = Integer.parseInt(statusParts[1]);
                } catch (NumberFormatException ignored) {
                }
            }
            if (statusParts.length >= 3) {
                reason = statusParts[2];
            }
        }

        String mime = "application/json";
        String encoding = "UTF-8";
        Map<String, String> hdrs = new HashMap<>();
        hdrs.put("Access-Control-Allow-Origin", "*");
        for (int i = 1; i < lines.length; i++) {
            int colon = lines[i].indexOf(':');
            if (colon <= 0) continue;
            String k = lines[i].substring(0, colon).trim();
            String v = lines[i].substring(colon + 1).trim();
            if ("content-type".equalsIgnoreCase(k)) {
                String[] ctParts = v.split(";", 2);
                mime = ctParts[0].trim();
                encoding = isTextMime(mime) ? "UTF-8" : null;
            } else if (!"connection".equalsIgnoreCase(k)) {
                hdrs.put(k, v);
            }
        }
        return new WebResourceResponse(mime, encoding, status, reason, hdrs, new ByteArrayInputStream(body));
    }

    private WebResourceResponse jsonErrorWebResponse(int status, String code, String message) {
        String body;
        try {
            JSONObject root = new JSONObject();
            JSONObject err = new JSONObject();
            err.put("code", code);
            err.put("message", message);
            root.put("error", err);
            body = root.toString();
        } catch (JSONException e) {
            body = "{\"error\":{\"code\":\"" + code + "\",\"message\":\"error\"}}";
        }
        Map<String, String> hdrs = new HashMap<>();
        hdrs.put("Access-Control-Allow-Origin", "*");
        hdrs.put("Cache-Control", "no-store");
        return new WebResourceResponse(
                "application/json",
                "UTF-8",
                status,
                status >= 400 ? "Error" : "OK",
                hdrs,
                new ByteArrayInputStream(body.getBytes(StandardCharsets.UTF_8))
        );
    }

    private static String guessPureMime(String path) {
        String lower = path.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".html")) return "text/html";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "text/javascript";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".ico")) return "image/x-icon";
        if (lower.endsWith(".woff2")) return "font/woff2";
        return "application/octet-stream";
    }

    private static boolean isTextMime(String mime) {
        if (mime == null) return false;
        String lower = mime.toLowerCase(Locale.ROOT);
        return lower.startsWith("text/")
                || lower.contains("json")
                || lower.contains("xml")
                || lower.contains("javascript");
    }

    private void handleClient(Socket socket) {
        try (Socket s = socket) {
            s.setSoTimeout(30000);
            BufferedInputStream in = new BufferedInputStream(s.getInputStream());
            BufferedOutputStream out = new BufferedOutputStream(s.getOutputStream());

            String requestLine = readLine(in);
            if (requestLine == null || requestLine.isEmpty()) return;
            String[] parts = requestLine.split(" ");
            if (parts.length < 2) return;
            String method = parts[0].toUpperCase(Locale.ROOT);
            String fullTarget = parts[1];

            Map<String, String> reqHeaders = new HashMap<>();
            String line;
            while ((line = readLine(in)) != null && !line.isEmpty()) {
                int idx = line.indexOf(':');
                if (idx > 0) {
                    reqHeaders.put(
                            line.substring(0, idx).trim().toLowerCase(Locale.ROOT),
                            line.substring(idx + 1).trim()
                    );
                }
            }

            if ("OPTIONS".equals(method)) {
                writeResponse(out, 204, "No Content", "text/plain", new byte[0], null);
                return;
            }

            String path = fullTarget;
            String rawQuery = "";
            int qIdx = fullTarget.indexOf('?');
            if (qIdx >= 0) {
                path = fullTarget.substring(0, qIdx);
                rawQuery = fullTarget.substring(qIdx + 1);
            }
            Map<String, String> query = parseQuery(rawQuery);

            if (path.startsWith("/api/")) {
                handleApi(method, path, query, reqHeaders, out);
            } else {
                serveAsset(path, out);
            }
        } catch (Exception ignored) {
        }
    }

    private void handleApi(
            String method,
            String path,
            Map<String, String> query,
            Map<String, String> reqHeaders,
            OutputStream out
    ) throws IOException {
        try {
            if ("/api/health".equals(path)) {
                JSONObject res = new JSONObject();
                res.put("service", "nekorabli-android");
                res.put("version", "0.6.0-dash");
                res.put("status", "ok");
                res.put("phase", 6);
                res.put("phase_label", "Nekorabli Android 独立客户端（含 DASH/dash.js）");
                res.put("uptime_secs", (System.currentTimeMillis() - startedAtMs) / 1000L);
                JSONObject features = new JSONObject();
                features.put("recommendation_feed", true);
                features.put("search", true);
                features.put("up_profile", true);
                features.put("video_playback", true);
                features.put("dash_playback", true);
                features.put("comments", true);
                features.put("comment_post", hasCommentCookie());
                features.put("danmaku", true);
                res.put("features", features);
                JSONObject proxy = new JSONObject();
                proxy.put("timeout_secs", 12);
                proxy.put("cache_ttl_secs", 60);
                proxy.put("rate_limit_per_sec", 10);
                proxy.put("rate_limit_burst", 20);
                proxy.put("cookie_configured", !getCookie().isEmpty());
                res.put("proxy", proxy);
                writeJson(out, 200, res.toString());
                return;
            }

            if ("/api/feed".equals(path)) {
                handleFeed(query, out);
                return;
            }

            if ("/api/search".equals(path)) {
                handleSearch(query, out);
                return;
            }

            if ("/api/video/stream".equals(path)) {
                handleStreamMp4(query, reqHeaders, out);
                return;
            }

            if ("/api/video/mpd".equals(path)) {
                handleDashMpd(query, out);
                return;
            }

            if ("/api/video/dash-stream".equals(path)) {
                handleDashStream(query, reqHeaders, out);
                return;
            }

            if (path.startsWith("/api/up/")) {
                String rest = path.substring("/api/up/".length());
                if (rest.endsWith("/videos")) {
                    long mid = parseLong(rest.substring(0, rest.length() - "/videos".length()), 0);
                    handleUpVideos(mid, query, out);
                } else {
                    long mid = parseLong(rest, 0);
                    handleUpProfile(mid, out);
                }
                return;
            }

            if (path.startsWith("/api/video/")) {
                String rest = path.substring("/api/video/".length());
                String[] segs = rest.split("/");
                String bvid = segs[0];
                if (!BVID_PATTERN.matcher(bvid).matches()) {
                    writeError(out, 400, "BAD_REQUEST", "无效的 BV 号格式: " + bvid);
                    return;
                }
                if (segs.length == 1) {
                    handleVideoDetail(bvid, out);
                } else if (segs.length == 2 && "related".equals(segs[1])) {
                    handleRelated(bvid, out);
                } else if (segs.length == 2 && "playurl".equals(segs[1])) {
                    handlePlayurl(bvid, query, out);
                } else if (segs.length == 2 && "danmaku".equals(segs[1])) {
                    handleDanmaku(bvid, query, out);
                } else if (segs.length == 2 && "comments".equals(segs[1])) {
                    if ("POST".equals(method)) {
                        writeError(out, 401, "AUTH_REQUIRED", "当前为匿名浏览模式，未配置授权 Cookie（SESSDATA / bili_jct），暂不支持发表评论。");
                    } else {
                        handleComments(bvid, query, out);
                    }
                } else if (segs.length == 4 && "comments".equals(segs[1]) && "replies".equals(segs[3])) {
                    handleSubReplies(bvid, segs[2], query, out);
                } else {
                    writeError(out, 404, "NOT_FOUND", "未知接口路径: " + path);
                }
                return;
            }

            writeError(out, 404, "NOT_FOUND", "未知接口路径: " + path);
        } catch (Exception e) {
            writeError(out, 502, "UPSTREAM_ERROR", "请求上游接口失败: " + (e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage()));
        }
    }

    private void handleFeed(Map<String, String> query, OutputStream out) throws Exception {
        String category = query.getOrDefault("category", "recommend");
        int page = Math.max(1, (int) parseLong(query.get("page"), 1));
        int pageSize = Math.min(30, Math.max(4, (int) parseLong(query.get("page_size"), 20)));
        boolean refresh = "true".equalsIgnoreCase(query.get("refresh"));

        String cacheKey = "feed:" + category + ":" + page + ":" + pageSize;
        if (!refresh) {
            String cached = getCache(cacheKey);
            if (cached != null) {
                JSONObject obj = new JSONObject(cached);
                obj.put("cached", true);
                writeJson(out, 200, obj.toString());
                return;
            }
        }

        JSONArray items = new JSONArray();
        String source;
        String endpoint;
        boolean hasMore;

        if ("recommend".equals(category)) {
            source = "wbi_rcmd";
            endpoint = "/x/web-interface/wbi/index/top/feed/rcmd";
            String url = BILI_API + endpoint + "?ps=" + pageSize + "&fresh_type=4&fresh_idx=" + page;
            JSONObject env = httpGetJson(url);
            if (env.optInt("code", -1) != 0) {
                writeError(out, 502, "UPSTREAM_ERROR", "推荐接口返回 code=" + env.optInt("code") + ": " + env.optString("message"));
                return;
            }
            JSONArray rawList = env.optJSONObject("data") != null ? env.optJSONObject("data").optJSONArray("item") : null;
            if (rawList != null) {
                for (int i = 0; i < rawList.length(); i++) {
                    JSONObject raw = rawList.optJSONObject(i);
                    if (raw == null || !"av".equals(raw.optString("goto"))) continue;
                    JSONObject norm = normalizeVideo(raw);
                    if (norm != null) items.put(norm);
                }
            }
            hasMore = items.length() > 0;
        } else if ("popular".equals(category)) {
            source = "popular";
            endpoint = "/x/web-interface/popular";
            String url = BILI_API + endpoint + "?pn=" + page + "&ps=" + pageSize;
            JSONObject env = httpGetJson(url);
            if (env.optInt("code", -1) != 0) {
                writeError(out, 502, "UPSTREAM_ERROR", "热门接口返回 code=" + env.optInt("code") + ": " + env.optString("message"));
                return;
            }
            JSONObject data = env.optJSONObject("data");
            JSONArray rawList = data != null ? data.optJSONArray("list") : null;
            if (rawList != null) {
                for (int i = 0; i < rawList.length(); i++) {
                    JSONObject norm = normalizeVideo(rawList.optJSONObject(i));
                    if (norm != null) items.put(norm);
                }
            }
            hasMore = data != null && !data.optBoolean("no_more", false) && items.length() > 0;
        } else {
            int rid = categoryRid(category);
            if (rid <= 0) {
                writeError(out, 400, "BAD_REQUEST", "不支持的视频分类: " + category);
                return;
            }
            source = "ranking_v2";
            endpoint = "/x/web-interface/ranking/v2";
            String listCacheKey = "ranking:" + rid;
            JSONArray allItems;
            String cachedAll = refresh ? null : getCache(listCacheKey);
            if (cachedAll != null) {
                allItems = new JSONArray(cachedAll);
            } else {
                JSONObject env = httpGetJson(BILI_API + endpoint + "?rid=" + rid + "&type=all");
                if (env.optInt("code", -1) != 0) {
                    writeError(out, 502, "UPSTREAM_ERROR", "分区榜单返回 code=" + env.optInt("code") + ": " + env.optString("message"));
                    return;
                }
                allItems = new JSONArray();
                JSONArray rawList = env.optJSONObject("data") != null ? env.optJSONObject("data").optJSONArray("list") : null;
                if (rawList != null) {
                    for (int i = 0; i < rawList.length(); i++) {
                        JSONObject norm = normalizeVideo(rawList.optJSONObject(i));
                        if (norm != null) allItems.put(norm);
                    }
                }
                putCache(listCacheKey, allItems.toString(), 60_000L);
            }
            int start = (page - 1) * pageSize;
            int end = Math.min(allItems.length(), start + pageSize);
            for (int i = start; i < end; i++) {
                items.put(allItems.optJSONObject(i));
            }
            hasMore = end < allItems.length();
        }

        JSONObject res = new JSONObject();
        res.put("items", items);
        res.put("category", category);
        res.put("source", source);
        res.put("source_endpoint", endpoint);
        res.put("page", page);
        res.put("page_size", pageSize);
        res.put("has_more", hasMore);
        res.put("cached", false);
        res.put("fetched_at", System.currentTimeMillis() / 1000L);
        putCache(cacheKey, res.toString(), 60_000L);
        writeJson(out, 200, res.toString());
    }

    private void handleSearch(Map<String, String> query, OutputStream out) throws Exception {
        String keyword = query.getOrDefault("keyword", "").trim();
        if (keyword.isEmpty()) {
            writeError(out, 400, "BAD_REQUEST", "搜索关键词不能为空");
            return;
        }
        String type = query.getOrDefault("type", "video");
        String order = query.getOrDefault("order", "");
        int page = Math.max(1, (int) parseLong(query.get("page"), 1));

        String apiType = "video";
        String extra = "";
        if ("up".equals(type)) {
            apiType = "bili_user";
            extra = "&user_type=1";
        } else if ("user".equals(type)) {
            apiType = "bili_user";
            extra = "&user_type=0";
        } else if ("bangumi".equals(type)) {
            apiType = "media_bangumi";
        }

        StringBuilder sb = new StringBuilder();
        sb.append(BILI_API).append("/x/web-interface/wbi/search/type?search_type=").append(apiType)
                .append("&keyword=").append(enc(keyword))
                .append("&page=").append(page)
                .append(extra);
        if (!order.isEmpty() && !"default".equals(order)) {
            sb.append("&order=").append(enc(order));
        }

        JSONObject env = httpGetJson(sb.toString());
        if (env.optInt("code", -1) != 0) {
            writeError(out, 502, "UPSTREAM_ERROR", "搜索接口返回 code=" + env.optInt("code") + ": " + env.optString("message"));
            return;
        }
        JSONObject data = env.optJSONObject("data");
        JSONArray result = data != null ? data.optJSONArray("result") : null;

        JSONArray videos = new JSONArray();
        JSONArray users = new JSONArray();
        JSONArray bangumi = new JSONArray();

        if (result != null) {
            for (int i = 0; i < result.length(); i++) {
                JSONObject r = result.optJSONObject(i);
                if (r == null) continue;
                if ("video".equals(type)) {
                    String bvid = r.optString("bvid", "");
                    if (bvid.isEmpty()) continue;
                    JSONObject v = new JSONObject();
                    v.put("bvid", bvid);
                    v.put("title", stripHtml(r.optString("title", "")));
                    v.put("cover", normalizeHttps(r.optString("pic", "")));
                    v.put("duration_secs", parseDurationString(r.optString("duration", "0")));
                    v.put("author_mid", r.optLong("mid", 0));
                    v.put("author_name", r.optString("author", ""));
                    String upic = normalizeHttps(r.optString("upic", ""));
                    if (!upic.isEmpty()) v.put("author_face", upic);
                    v.put("view_count", r.optLong("play", 0));
                    v.put("danmaku_count", r.optLong("video_review", 0));
                    v.put("published_at", r.optLong("pubdate", 0));
                    videos.put(v);
                } else if ("up".equals(type) || "user".equals(type)) {
                    JSONObject u = new JSONObject();
                    u.put("mid", r.optLong("mid", 0));
                    u.put("name", r.optString("uname", ""));
                    u.put("face", normalizeHttps(r.optString("upic", "")));
                    u.put("sign", r.optString("usign", ""));
                    u.put("fans", r.optLong("fans", 0));
                    u.put("videos", r.optLong("videos", 0));
                    u.put("level", r.optInt("level", 0));
                    u.put("is_up", r.optInt("is_upuser", 0) == 1 || r.optLong("videos", 0) > 0);
                    JSONObject official = r.optJSONObject("official_verify");
                    if (official != null && !official.optString("desc", "").isEmpty()) {
                        u.put("official_title", official.optString("desc"));
                    }
                    users.put(u);
                } else if ("bangumi".equals(type)) {
                    JSONObject b = new JSONObject();
                    b.put("season_id", r.optLong("season_id", 0));
                    b.put("media_id", r.optLong("media_id", 0));
                    b.put("title", stripHtml(r.optString("title", "")));
                    b.put("cover", normalizeHttps(r.optString("cover", "")));
                    b.put("styles", r.optString("styles", ""));
                    b.put("areas", r.optString("areas", ""));
                    b.put("index_show", r.optString("index_show", ""));
                    b.put("url", normalizeHttps(r.optString("url", "")));
                    b.put("desc", r.optString("desc", ""));
                    bangumi.put(b);
                }
            }
        }

        JSONObject res = new JSONObject();
        res.put("keyword", keyword);
        res.put("search_type", type);
        res.put("order", order);
        res.put("page", page);
        res.put("page_size", 20);
        res.put("total_results", data != null ? data.optLong("numResults", 0) : 0);
        res.put("total_pages", data != null ? Math.max(1, data.optInt("numPages", 1)) : 1);
        res.put("videos", videos);
        res.put("users", users);
        res.put("bangumi", bangumi);
        res.put("source_endpoint", "/x/web-interface/wbi/search/type");
        res.put("cached", false);
        writeJson(out, 200, res.toString());
    }

    private void handleUpProfile(long mid, OutputStream out) throws Exception {
        if (mid <= 0) {
            writeError(out, 400, "BAD_REQUEST", "无效的 UP 主 UID");
            return;
        }
        JSONObject env = httpGetJson(BILI_API + "/x/web-interface/card?mid=" + mid);
        if (env.optInt("code", -1) != 0 || env.optJSONObject("data") == null) {
            writeError(out, 502, "UPSTREAM_ERROR", "UP 主资料接口返回错误");
            return;
        }
        JSONObject data = env.optJSONObject("data");
        JSONObject card = data.optJSONObject("card");
        if (card == null) {
            writeError(out, 502, "UPSTREAM_ERROR", "UP 主资料为空");
            return;
        }
        JSONObject res = new JSONObject();
        res.put("mid", mid);
        res.put("name", card.optString("name", ""));
        res.put("face", normalizeHttps(card.optString("face", "")));
        res.put("sign", card.optString("sign", ""));
        res.put("follower", data.optLong("follower", card.optLong("fans", 0)));
        res.put("following", card.optLong("attention", 0));
        res.put("archive_count", data.optLong("archive_count", 0));
        res.put("like_count", data.optLong("like_num", 0));
        JSONObject levelInfo = card.optJSONObject("level_info");
        res.put("level", levelInfo != null ? levelInfo.optInt("current_level", 0) : 0);
        JSONObject official = card.optJSONObject("Official");
        if (official != null && !official.optString("title", "").isEmpty()) {
            res.put("official_title", official.optString("title"));
        }
        res.put("source_endpoint", "/x/web-interface/card");
        res.put("cached", false);
        writeJson(out, 200, res.toString());
    }

    private void handleUpVideos(long mid, Map<String, String> query, OutputStream out) throws Exception {
        if (mid <= 0) {
            writeError(out, 400, "BAD_REQUEST", "无效的 UP 主 UID");
            return;
        }
        String order = query.getOrDefault("order", "pubdate");
        int page = Math.max(1, (int) parseLong(query.get("page"), 1));
        int pageSize = Math.min(30, Math.max(1, (int) parseLong(query.get("page_size"), 20)));

        String url = BILI_API + "/x/polymer/web-space/home/seasons_series?mid=" + mid + "&page_num=1&page_size=20";
        JSONObject env = httpGetJson(url);
        List<JSONObject> list = new ArrayList<>();
        if (env.optInt("code", -1) == 0 && env.optJSONObject("data") != null) {
            JSONObject lists = env.optJSONObject("data").optJSONObject("items_lists");
            if (lists != null) {
                collectArchives(lists.optJSONArray("seasons_list"), list);
                collectArchives(lists.optJSONArray("series_list"), list);
            }
        }
        if ("click".equals(order)) {
            list.sort((a, b) -> Long.compare(b.optLong("view_count"), a.optLong("view_count")));
        } else {
            list.sort((a, b) -> Long.compare(b.optLong("published_at"), a.optLong("published_at")));
        }
        int start = (page - 1) * pageSize;
        int end = Math.min(list.size(), start + pageSize);
        JSONArray items = new JSONArray();
        for (int i = start; i < end; i++) {
            items.put(list.get(i));
        }
        JSONObject res = new JSONObject();
        res.put("mid", mid);
        res.put("items", items);
        res.put("page", page);
        res.put("page_size", pageSize);
        res.put("total", list.size());
        res.put("has_more", end < list.size());
        res.put("is_partial", true);
        res.put("notice", "匿名状态下全量投稿列表接口受风控限制，当前已回退展示官方公开合集视频。");
        res.put("source_endpoint", "/x/polymer/web-space/home/seasons_series");
        res.put("cached", false);
        writeJson(out, 200, res.toString());
    }

    private void collectArchives(JSONArray groupList, List<JSONObject> out) throws JSONException {
        if (groupList == null) return;
        for (int i = 0; i < groupList.length(); i++) {
            JSONObject group = groupList.optJSONObject(i);
            if (group == null) continue;
            JSONArray archives = group.optJSONArray("archives");
            if (archives == null) continue;
            for (int j = 0; j < archives.length(); j++) {
                JSONObject a = archives.optJSONObject(j);
                if (a == null || a.optString("bvid", "").isEmpty()) continue;
                JSONObject v = new JSONObject();
                v.put("bvid", a.optString("bvid"));
                v.put("title", a.optString("title", ""));
                v.put("cover", normalizeHttps(a.optString("pic", "")));
                v.put("duration_secs", a.optLong("duration", 0));
                v.put("author_mid", 0);
                v.put("author_name", "");
                JSONObject stat = a.optJSONObject("stat");
                v.put("view_count", stat != null ? stat.optLong("view", 0) : 0);
                v.put("danmaku_count", 0);
                v.put("published_at", a.optLong("pubdate", 0));
                out.add(v);
            }
        }
    }

    private void handleVideoDetail(String bvid, OutputStream out) throws Exception {
        String cacheKey = "video:detail:" + bvid;
        String cached = getCache(cacheKey);
        if (cached != null) {
            JSONObject obj = new JSONObject(cached);
            obj.put("cached", true);
            writeJson(out, 200, obj.toString());
            return;
        }

        JSONObject plEnv = httpGetJson(BILI_API + "/x/player/pagelist?bvid=" + bvid);
        if (plEnv.optInt("code", -1) != 0 || plEnv.optJSONArray("data") == null || plEnv.optJSONArray("data").length() == 0) {
            writeError(out, 502, "UPSTREAM_ERROR", "无法获取视频分 P 信息: " + plEnv.optString("message"));
            return;
        }
        JSONArray rawPages = plEnv.optJSONArray("data");
        JSONArray pages = new JSONArray();
        long totalDuration = 0;
        for (int i = 0; i < rawPages.length(); i++) {
            JSONObject rp = rawPages.optJSONObject(i);
            if (rp == null) continue;
            JSONObject p = new JSONObject();
            p.put("cid", rp.optLong("cid", 0));
            p.put("page", rp.optInt("page", i + 1));
            p.put("part", rp.optString("part", ""));
            long dur = rp.optLong("duration", 0);
            p.put("duration_secs", dur);
            totalDuration += dur;
            String ff = normalizeHttps(rp.optString("first_frame", ""));
            if (!ff.isEmpty()) p.put("first_frame", ff);
            pages.put(p);
        }

        JSONObject firstPage = pages.getJSONObject(0);
        String desc = "";
        try {
            JSONObject descEnv = httpGetJson(BILI_API + "/x/web-interface/archive/desc?bvid=" + bvid);
            if (descEnv.optInt("code", -1) == 0) {
                desc = descEnv.optString("data", "").trim();
            }
        } catch (Exception ignored) {
        }

        String title = firstPage.optString("part", bvid);
        String cover = firstPage.optString("first_frame", "");
        long aid = 0;
        long pubdate = 0;
        long view = 0;
        long danmaku = 0;
        long like = 0;
        long authorMid = 0;
        String authorName = "";
        String authorFace = "";
        String categoryName = "";

        try {
            JSONObject searchEnv = httpGetJson(BILI_API + "/x/web-interface/wbi/search/type?search_type=video&keyword=" + enc(bvid) + "&page=1");
            JSONArray results = searchEnv.optJSONObject("data") != null ? searchEnv.optJSONObject("data").optJSONArray("result") : null;
            if (results != null) {
                for (int i = 0; i < results.length(); i++) {
                    JSONObject item = results.optJSONObject(i);
                    if (item != null && bvid.equalsIgnoreCase(item.optString("bvid"))) {
                        title = stripHtml(item.optString("title", title));
                        cover = normalizeHttps(item.optString("pic", cover));
                        aid = item.optLong("aid", 0);
                        pubdate = item.optLong("pubdate", 0);
                        view = item.optLong("play", 0);
                        danmaku = item.optLong("video_review", 0);
                        like = item.optLong("like", 0);
                        authorMid = item.optLong("mid", 0);
                        authorName = item.optString("author", "");
                        authorFace = normalizeHttps(item.optString("upic", ""));
                        categoryName = item.optString("typename", "");
                        break;
                    }
                }
            }
        } catch (Exception ignored) {
        }

        JSONObject author = new JSONObject();
        author.put("mid", authorMid);
        author.put("name", authorName);
        author.put("face", authorFace);
        if (authorMid > 0) {
            try {
                JSONObject cardEnv = httpGetJson(BILI_API + "/x/web-interface/card?mid=" + authorMid);
                if (cardEnv.optInt("code", -1) == 0 && cardEnv.optJSONObject("data") != null) {
                    JSONObject data = cardEnv.optJSONObject("data");
                    JSONObject card = data.optJSONObject("card");
                    if (card != null) {
                        author.put("name", card.optString("name", authorName));
                        author.put("face", normalizeHttps(card.optString("face", authorFace)));
                        if (!card.optString("sign", "").isEmpty()) author.put("sign", card.optString("sign"));
                        author.put("follower", data.optLong("follower", 0));
                        JSONObject li = card.optJSONObject("level_info");
                        if (li != null) author.put("level", li.optInt("current_level", 0));
                    }
                }
            } catch (Exception ignored) {
            }
        }

        JSONObject stat = new JSONObject();
        stat.put("view", view);
        stat.put("danmaku", danmaku);
        if (like > 0) stat.put("like", like);

        JSONObject res = new JSONObject();
        res.put("bvid", bvid);
        if (aid > 0) res.put("aid", aid);
        res.put("cid", firstPage.optLong("cid"));
        res.put("title", title);
        res.put("cover", cover);
        res.put("desc", desc);
        if (!categoryName.isEmpty()) res.put("category_name", categoryName);
        res.put("published_at", pubdate);
        res.put("duration_secs", totalDuration);
        res.put("author", author);
        res.put("stat", stat);
        res.put("pages", pages);
        res.put("metadata_source", "android_public_fallback");
        res.put("cached", false);
        putCache(cacheKey, res.toString(), 120_000L);
        writeJson(out, 200, res.toString());
    }

    private void handleRelated(String bvid, OutputStream out) throws Exception {
        JSONObject env = httpGetJson(BILI_API + "/x/web-interface/archive/related?bvid=" + bvid);
        JSONArray items = new JSONArray();
        JSONArray data = env.optJSONArray("data");
        if (data != null) {
            int limit = Math.min(20, data.length());
            for (int i = 0; i < limit; i++) {
                JSONObject norm = normalizeVideo(data.optJSONObject(i));
                if (norm != null) items.put(norm);
            }
        }
        writeJson(out, 200, items.toString());
    }

    private JSONObject resolveDash(String bvid, long cid, int requestedQn) throws Exception {
        String key = bvid + ":" + cid + ":" + requestedQn;
        JSONObject cached = dashCache.get(key);
        if (cached != null && System.currentTimeMillis() < cached.optLong("_exp")) {
            return cached;
        }
        String url = BILI_API + "/x/player/playurl?bvid=" + bvid + "&cid=" + cid + "&qn=" + requestedQn + "&fnval=4048&fourk=1";
        JSONObject env = httpGetJson(url);
        if (env.optInt("code", -1) != 0 || env.optJSONObject("data") == null || env.optJSONObject("data").optJSONObject("dash") == null) {
            return null;
        }
        JSONObject dash = env.optJSONObject("data").optJSONObject("dash");
        Map<Integer, JSONObject> videos = pickBestDashTracks(dash.optJSONArray("video"), true);
        Map<Integer, JSONObject> audios = pickBestDashTracks(dash.optJSONArray("audio"), false);
        if (videos.isEmpty()) return null;

        List<Integer> vIds = new ArrayList<>(videos.keySet());
        Collections.sort(vIds, (a, b) -> Integer.compare(b, a));
        int actualQn = videos.containsKey(requestedQn) ? requestedQn : vIds.get(0);

        JSONObject stored = new JSONObject();
        stored.put("_exp", System.currentTimeMillis() + 600_000L);
        stored.put("duration", Math.max(1L, dash.optLong("duration", 1L)));
        stored.put("actual_qn", actualQn);
        JSONArray vArr = new JSONArray();
        for (Integer id : vIds) vArr.put(videos.get(id));
        stored.put("video", vArr);
        JSONArray aArr = new JSONArray();
        List<JSONObject> aList = new ArrayList<>(audios.values());
        aList.sort((a, b) -> Long.compare(b.optLong("bandwidth"), a.optLong("bandwidth")));
        for (JSONObject a : aList) aArr.put(a);
        stored.put("audio", aArr);
        dashCache.put(key, stored);
        return stored;
    }

    private Map<Integer, JSONObject> pickBestDashTracks(JSONArray arr, boolean isVideo) throws JSONException {
        Map<Integer, JSONObject> best = new LinkedHashMap<>();
        if (arr == null) return best;
        for (int i = 0; i < arr.length(); i++) {
            JSONObject t = arr.optJSONObject(i);
            if (t == null) continue;
            String url = t.optString("base_url", t.optString("baseUrl", ""));
            if (!isAllowedMediaHost(url)) {
                JSONArray backups = t.optJSONArray("backup_url");
                if (backups == null) backups = t.optJSONArray("backupUrl");
                url = "";
                if (backups != null) {
                    for (int j = 0; j < backups.length(); j++) {
                        String b = backups.optString(j, "");
                        if (isAllowedMediaHost(b)) {
                            url = b;
                            break;
                        }
                    }
                }
            }
            if (url.isEmpty()) continue;
            int id = t.optInt("id", 0);
            String codecs = t.optString("codecs", "");
            long bw = t.optLong("bandwidth", 0);
            JSONObject sb = t.optJSONObject("segment_base");
            if (sb == null) sb = t.optJSONObject("SegmentBase");
            JSONObject entry = new JSONObject();
            entry.put("id", id);
            entry.put("url", url);
            entry.put("bandwidth", bw);
            entry.put("mime_type", t.optString("mime_type", t.optString("mimeType", isVideo ? "video/mp4" : "audio/mp4")));
            entry.put("codecs", codecs);
            entry.put("width", t.optInt("width", 0));
            entry.put("height", t.optInt("height", 0));
            entry.put("frame_rate", t.optString("frame_rate", t.optString("frameRate", "")));
            entry.put("init", sb != null ? sb.optString("initialization", sb.optString("Initialization", "")) : "");
            entry.put("index", sb != null ? sb.optString("index_range", sb.optString("indexRange", "")) : "");

            JSONObject prev = best.get(id);
            if (prev == null) {
                best.put(id, entry);
            } else if (isVideo) {
                int pNew = codecPriority(codecs);
                int pOld = codecPriority(prev.optString("codecs", ""));
                if (pNew > pOld || (pNew == pOld && bw > prev.optLong("bandwidth"))) {
                    best.put(id, entry);
                }
            } else if (bw > prev.optLong("bandwidth")) {
                best.put(id, entry);
            }
        }
        return best;
    }

    private int codecPriority(String codecs) {
        String lower = codecs.toLowerCase(Locale.ROOT);
        if (lower.startsWith("avc1")) return 3;
        if (lower.startsWith("hvc1") || lower.startsWith("hev1")) return 2;
        if (lower.startsWith("av01")) return 1;
        return 0;
    }

    private JSONObject resolveMp4(String bvid, long cid, int requestedQn) throws Exception {
        String url = BILI_API + "/x/player/playurl?bvid=" + bvid + "&cid=" + cid + "&qn=" + requestedQn + "&fnval=1&platform=html5";
        JSONObject env = httpGetJson(url);
        if (env.optInt("code", -1) != 0 || env.optJSONObject("data") == null) return null;
        JSONObject data = env.optJSONObject("data");
        JSONArray durl = data.optJSONArray("durl");
        if (durl == null || durl.length() == 0) return null;
        JSONObject d0 = durl.getJSONObject(0);
        String mediaUrl = d0.optString("url", "");
        if (!isAllowedMediaHost(mediaUrl)) return null;
        int actualQn = data.optInt("quality", requestedQn);
        mp4UrlCache.put(bvid + ":" + cid + ":" + actualQn, mediaUrl);
        mp4UrlCache.put(bvid + ":" + cid + ":" + requestedQn, mediaUrl);
        return data;
    }

    private void handlePlayurl(String bvid, Map<String, String> query, OutputStream out) throws Exception {
        long cid = parseLong(query.get("cid"), 0);
        int requestedQn = (int) parseLong(query.get("qn"), 80);
        String mode = query.getOrDefault("mode", "auto").toLowerCase(Locale.ROOT);
        if (cid <= 0) {
            writeError(out, 400, "BAD_REQUEST", "无效的 cid");
            return;
        }
        boolean hasCookie = !getCookie().isEmpty();

        if ("dash".equals(mode)) {
            JSONObject dash = resolveDash(bvid, cid, requestedQn);
            if (dash == null) {
                writeError(out, 502, "UPSTREAM_ERROR", "未能获取到可用的 DASH 音视频流");
                return;
            }
            writeJson(out, 200, buildDashPlayurlJson(bvid, cid, dash, hasCookie).toString());
            return;
        }

        if ("mp4".equals(mode)) {
            JSONObject mp4 = resolveMp4(bvid, cid, requestedQn);
            if (mp4 == null) {
                writeError(out, 502, "UPSTREAM_ERROR", "未能获取到 MP4 视频流");
                return;
            }
            writeJson(out, 200, buildMp4PlayurlJson(bvid, cid, mp4, true).toString());
            return;
        }

        JSONObject dash = resolveDash(bvid, cid, requestedQn);
        if (hasCookie && dash != null) {
            writeJson(out, 200, buildDashPlayurlJson(bvid, cid, dash, true).toString());
            return;
        }
        JSONObject mp4 = resolveMp4(bvid, cid, requestedQn);
        if (mp4 != null && dash != null) {
            int dashQn = dash.optInt("actual_qn", 0);
            int mp4Qn = mp4.optInt("quality", 0);
            if (dashQn >= mp4Qn || dashQn >= 80) {
                writeJson(out, 200, buildDashPlayurlJson(bvid, cid, dash, hasCookie).toString());
            } else {
                writeJson(out, 200, buildMp4PlayurlJson(bvid, cid, mp4, true).toString());
            }
        } else if (mp4 != null) {
            writeJson(out, 200, buildMp4PlayurlJson(bvid, cid, mp4, false).toString());
        } else if (dash != null) {
            writeJson(out, 200, buildDashPlayurlJson(bvid, cid, dash, hasCookie).toString());
        } else {
            writeError(out, 502, "UPSTREAM_ERROR", "无法获取视频播放地址");
        }
    }

    private JSONObject buildDashPlayurlJson(String bvid, long cid, JSONObject dash, boolean hasCookie) throws JSONException {
        int actualQn = dash.optInt("actual_qn", 32);
        String mpdUrl = "/api/video/mpd?bvid=" + bvid + "&cid=" + cid + "&qn=" + actualQn;
        JSONArray qualities = new JSONArray();
        JSONArray vArr = dash.optJSONArray("video");
        String codecs = "";
        if (vArr != null) {
            for (int i = 0; i < vArr.length(); i++) {
                JSONObject v = vArr.optJSONObject(i);
                int qn = v.optInt("id", 0);
                JSONObject q = new JSONObject();
                q.put("qn", qn);
                q.put("label", qualityLabel(qn));
                qualities.put(q);
                if (qn == actualQn) codecs = v.optString("codecs", "");
            }
        }
        JSONObject res = new JSONObject();
        res.put("bvid", bvid);
        res.put("cid", cid);
        res.put("format", "dash");
        res.put("current_qn", actualQn);
        res.put("qualities", qualities);
        res.put("stream_url", mpdUrl);
        res.put("mpd_url", mpdUrl);
        res.put("dash_available", true);
        if (!codecs.isEmpty()) res.put("codecs", codecs);
        if (!hasCookie && actualQn < 80) {
            res.put("note", "当前为匿名模式，官方接口限制 1080P+ 需本人账号授权（匿名返回 DASH 480P/360P 或智能切换 720P MP4）。");
        }
        res.put("duration_ms", dash.optLong("duration", 1) * 1000L);
        res.put("size_bytes", 0);
        res.put("source_endpoint", "/x/player/playurl?fnval=4048");
        res.put("cached", false);
        return res;
    }

    private JSONObject buildMp4PlayurlJson(String bvid, long cid, JSONObject mp4, boolean dashAvailable) throws JSONException {
        int actualQn = mp4.optInt("quality", 64);
        JSONArray durl = mp4.optJSONArray("durl");
        JSONObject d0 = durl != null && durl.length() > 0 ? durl.optJSONObject(0) : null;
        JSONArray acceptQ = mp4.optJSONArray("accept_quality");
        JSONArray acceptD = mp4.optJSONArray("accept_description");
        JSONArray qualities = new JSONArray();
        if (acceptQ != null) {
            for (int i = 0; i < acceptQ.length(); i++) {
                int qn = acceptQ.optInt(i, 0);
                JSONObject q = new JSONObject();
                q.put("qn", qn);
                q.put("label", acceptD != null && i < acceptD.length() ? acceptD.optString(i) : qualityLabel(qn));
                qualities.put(q);
            }
        }
        JSONObject res = new JSONObject();
        res.put("bvid", bvid);
        res.put("cid", cid);
        res.put("format", "mp4");
        res.put("current_qn", actualQn);
        res.put("qualities", qualities);
        res.put("stream_url", "/api/video/stream?bvid=" + bvid + "&cid=" + cid + "&qn=" + actualQn);
        res.put("dash_available", dashAvailable);
        res.put("codecs", "avc1 / mp4");
        res.put("note", "匿名状态下自动选用 720P MP4；可在设置或播放器栏切换至 DASH (dash.js)。");
        res.put("duration_ms", d0 != null ? d0.optLong("length", 0) : 0);
        res.put("size_bytes", d0 != null ? d0.optLong("size", 0) : 0);
        res.put("source_endpoint", "/x/player/playurl");
        res.put("cached", false);
        return res;
    }

    private void handleDashMpd(Map<String, String> query, OutputStream out) throws Exception {
        String bvid = query.getOrDefault("bvid", "");
        long cid = parseLong(query.get("cid"), 0);
        int qn = (int) parseLong(query.get("qn"), 80);
        JSONObject dash = resolveDash(bvid, cid, qn);
        if (dash == null) {
            writeError(out, 502, "UPSTREAM_ERROR", "未能生成 DASH MPD 清单");
            return;
        }
        int actualQn = dash.optInt("actual_qn", qn);
        long dur = dash.optLong("duration", 1);
        JSONArray vArr = dash.optJSONArray("video");
        JSONArray aArr = dash.optJSONArray("audio");
        JSONObject selectedV = null;
        if (vArr != null) {
            for (int i = 0; i < vArr.length(); i++) {
                JSONObject v = vArr.optJSONObject(i);
                if (v.optInt("id") == actualQn) {
                    selectedV = v;
                    break;
                }
            }
            if (selectedV == null && vArr.length() > 0) selectedV = vArr.optJSONObject(0);
        }
        JSONObject selectedA = aArr != null && aArr.length() > 0 ? aArr.optJSONObject(0) : null;

        StringBuilder xml = new StringBuilder();
        xml.append("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n");
        xml.append("<MPD xmlns=\"urn:mpeg:dash:schema:mpd:2011\" type=\"static\" mediaPresentationDuration=\"PT")
                .append(dur).append("S\" minBufferTime=\"PT2S\" profiles=\"urn:mpeg:dash:profile:isoff-on-demand:2011\">\n");
        xml.append("  <Period id=\"0\" duration=\"PT").append(dur).append("S\">\n");
        if (selectedV != null) {
            String baseUrl = "/api/video/dash-stream?bvid=" + bvid + "&cid=" + cid + "&kind=video&id=" + selectedV.optInt("id") + "&qn=" + actualQn;
            xml.append("    <AdaptationSet id=\"video\" contentType=\"video\" segmentAlignment=\"true\" startWithSAP=\"1\">\n");
            xml.append("      <Representation id=\"v-").append(selectedV.optInt("id"))
                    .append("\" mimeType=\"").append(xmlEsc(selectedV.optString("mime_type")))
                    .append("\" codecs=\"").append(xmlEsc(selectedV.optString("codecs")))
                    .append("\" width=\"").append(selectedV.optInt("width"))
                    .append("\" height=\"").append(selectedV.optInt("height"))
                    .append("\" bandwidth=\"").append(selectedV.optLong("bandwidth")).append("\">\n");
            xml.append("        <BaseURL>").append(xmlEsc(baseUrl)).append("</BaseURL>\n");
            String idx = selectedV.optString("index", "");
            if (!idx.isEmpty()) {
                xml.append("        <SegmentBase indexRange=\"").append(xmlEsc(idx)).append("\">\n");
                String init = selectedV.optString("init", "");
                if (!init.isEmpty()) {
                    xml.append("          <Initialization range=\"").append(xmlEsc(init)).append("\"/>\n");
                }
                xml.append("        </SegmentBase>\n");
            }
            xml.append("      </Representation>\n    </AdaptationSet>\n");
        }
        if (selectedA != null) {
            String baseUrl = "/api/video/dash-stream?bvid=" + bvid + "&cid=" + cid + "&kind=audio&id=" + selectedA.optInt("id") + "&qn=" + actualQn;
            xml.append("    <AdaptationSet id=\"audio\" contentType=\"audio\" segmentAlignment=\"true\" startWithSAP=\"1\">\n");
            xml.append("      <Representation id=\"a-").append(selectedA.optInt("id"))
                    .append("\" mimeType=\"").append(xmlEsc(selectedA.optString("mime_type")))
                    .append("\" codecs=\"").append(xmlEsc(selectedA.optString("codecs")))
                    .append("\" bandwidth=\"").append(selectedA.optLong("bandwidth")).append("\">\n");
            xml.append("        <BaseURL>").append(xmlEsc(baseUrl)).append("</BaseURL>\n");
            String idx = selectedA.optString("index", "");
            if (!idx.isEmpty()) {
                xml.append("        <SegmentBase indexRange=\"").append(xmlEsc(idx)).append("\">\n");
                String init = selectedA.optString("init", "");
                if (!init.isEmpty()) {
                    xml.append("          <Initialization range=\"").append(xmlEsc(init)).append("\"/>\n");
                }
                xml.append("        </SegmentBase>\n");
            }
            xml.append("      </Representation>\n    </AdaptationSet>\n");
        }
        xml.append("  </Period>\n</MPD>\n");
        writeResponse(out, 200, "OK", "application/dash+xml; charset=utf-8", xml.toString().getBytes(StandardCharsets.UTF_8), null);
    }

    private void handleStreamMp4(Map<String, String> query, Map<String, String> reqHeaders, OutputStream out) throws Exception {
        String bvid = query.getOrDefault("bvid", "");
        long cid = parseLong(query.get("cid"), 0);
        int qn = (int) parseLong(query.get("qn"), 64);
        String key = bvid + ":" + cid + ":" + qn;
        String url = mp4UrlCache.get(key);
        if (url == null) {
            resolveMp4(bvid, cid, qn);
            url = mp4UrlCache.get(key);
        }
        if (url == null || !isAllowedMediaHost(url)) {
            writeError(out, 400, "BAD_REQUEST", "无效的视频流地址");
            return;
        }
        proxyStream(url, reqHeaders.get("range"), out);
    }

    private void handleDashStream(Map<String, String> query, Map<String, String> reqHeaders, OutputStream out) throws Exception {
        String bvid = query.getOrDefault("bvid", "");
        long cid = parseLong(query.get("cid"), 0);
        int qn = (int) parseLong(query.get("qn"), 80);
        int id = (int) parseLong(query.get("id"), 0);
        String kind = query.getOrDefault("kind", "");
        JSONObject dash = resolveDash(bvid, cid, qn);
        if (dash == null) {
            writeError(out, 404, "NOT_FOUND", "DASH 轨道不存在");
            return;
        }
        JSONArray arr = "audio".equals(kind) ? dash.optJSONArray("audio") : dash.optJSONArray("video");
        String url = "";
        if (arr != null) {
            for (int i = 0; i < arr.length(); i++) {
                JSONObject t = arr.optJSONObject(i);
                if (t.optInt("id") == id) {
                    url = t.optString("url", "");
                    break;
                }
            }
        }
        if (url.isEmpty() || !isAllowedMediaHost(url)) {
            writeError(out, 400, "BAD_REQUEST", "无效的 DASH 轨道域名");
            return;
        }
        proxyStream(url, reqHeaders.get("range"), out);
    }

    private void proxyStream(String mediaUrl, String range, OutputStream out) throws IOException {
        HttpURLConnection conn = (HttpURLConnection) new URL(mediaUrl).openConnection();
        conn.setRequestMethod("GET");
        conn.setConnectTimeout(10000);
        conn.setReadTimeout(20000);
        conn.setRequestProperty("User-Agent", UA);
        conn.setRequestProperty("Referer", REFERER);
        if (range != null && !range.isEmpty()) {
            conn.setRequestProperty("Range", range);
        }
        int code = conn.getResponseCode();
        String reason = code == 206 ? "Partial Content" : "OK";
        String contentType = conn.getContentType();
        if (contentType == null) contentType = "video/mp4";
        long contentLength = conn.getContentLengthLong();
        String contentRange = conn.getHeaderField("Content-Range");

        StringBuilder hdr = new StringBuilder();
        hdr.append("HTTP/1.1 ").append(code).append(" ").append(reason).append("\r\n");
        hdr.append("Content-Type: ").append(contentType).append("\r\n");
        hdr.append("Accept-Ranges: bytes\r\n");
        if (contentRange != null) {
            hdr.append("Content-Range: ").append(contentRange).append("\r\n");
        }
        if (contentLength >= 0) {
            hdr.append("Content-Length: ").append(contentLength).append("\r\n");
        }
        hdr.append("Access-Control-Allow-Origin: *\r\n");
        hdr.append("Connection: close\r\n\r\n");
        out.write(hdr.toString().getBytes(StandardCharsets.ISO_8859_1));

        InputStream in = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
        if (in != null) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) != -1) {
                out.write(buf, 0, n);
            }
            in.close();
        }
        out.flush();
        conn.disconnect();
    }

    private void handleComments(String bvid, Map<String, String> query, OutputStream out) throws Exception {
        long aid = resolveAid(bvid);
        if (aid <= 0) {
            writeError(out, 502, "UPSTREAM_ERROR", "未能解析视频 aid");
            return;
        }
        String sort = "new".equals(query.get("sort")) ? "new" : "hot";
        int mode = "new".equals(sort) ? 2 : 3;
        long next = parseLong(query.get("next"), 0);
        int ps = Math.min(30, Math.max(5, (int) parseLong(query.get("ps"), 20)));
        String url = BILI_API + "/x/v2/reply/main?type=1&oid=" + aid + "&mode=" + mode + "&next=" + next + "&ps=" + ps;
        JSONObject env = httpGetJson(url);
        if (env.optInt("code", -1) != 0 || env.optJSONObject("data") == null) {
            writeError(out, 502, "UPSTREAM_ERROR", "评论接口返回 code=" + env.optInt("code") + ": " + env.optString("message"));
            return;
        }
        JSONObject data = env.optJSONObject("data");
        JSONObject cursor = data.optJSONObject("cursor");
        JSONArray topComments = new JSONArray();
        JSONObject top = data.optJSONObject("top");
        if (top != null && top.optJSONObject("upper") != null) {
            topComments.put(normalizeComment(top.optJSONObject("upper"), true));
        }
        JSONArray items = new JSONArray();
        JSONArray replies = data.optJSONArray("replies");
        if (replies != null) {
            for (int i = 0; i < replies.length(); i++) {
                JSONObject r = replies.optJSONObject(i);
                if (r != null) items.put(normalizeComment(r, false));
            }
        }
        JSONObject res = new JSONObject();
        res.put("bvid", bvid);
        res.put("aid", aid);
        res.put("sort", sort);
        res.put("next_cursor", cursor != null ? cursor.optLong("next", 0) : 0);
        res.put("is_end", cursor != null && cursor.optBoolean("is_end", false));
        res.put("total_count", cursor != null ? cursor.optLong("all_count", 0) : items.length());
        res.put("can_post", hasCommentCookie());
        res.put("top_comments", topComments);
        res.put("items", items);
        res.put("source_endpoint", "/x/v2/reply/main");
        res.put("cached", false);
        writeJson(out, 200, res.toString());
    }

    private void handleSubReplies(String bvid, String root, Map<String, String> query, OutputStream out) throws Exception {
        long aid = resolveAid(bvid);
        int page = Math.max(1, (int) parseLong(query.get("page"), 1));
        int ps = Math.min(20, Math.max(5, (int) parseLong(query.get("page_size"), 10)));
        String url = BILI_API + "/x/v2/reply/reply?type=1&oid=" + aid + "&root=" + root + "&pn=" + page + "&ps=" + ps;
        JSONObject env = httpGetJson(url);
        JSONObject data = env.optJSONObject("data");
        JSONArray items = new JSONArray();
        if (data != null && data.optJSONArray("replies") != null) {
            JSONArray reps = data.optJSONArray("replies");
            for (int i = 0; i < reps.length(); i++) {
                JSONObject r = reps.optJSONObject(i);
                if (r != null) items.put(normalizeComment(r, false));
            }
        }
        JSONObject pageObj = data != null ? data.optJSONObject("page") : null;
        JSONObject res = new JSONObject();
        res.put("bvid", bvid);
        res.put("aid", aid);
        res.put("root", root);
        res.put("page", page);
        res.put("page_size", ps);
        res.put("total_count", pageObj != null ? pageObj.optLong("count", items.length()) : items.length());
        res.put("items", items);
        res.put("source_endpoint", "/x/v2/reply/reply");
        res.put("cached", false);
        writeJson(out, 200, res.toString());
    }

    private long resolveAid(String bvid) throws Exception {
        String key = "video:detail:" + bvid;
        String cached = getCache(key);
        if (cached != null) {
            long aid = new JSONObject(cached).optLong("aid", 0);
            if (aid > 0) return aid;
        }
        JSONObject searchEnv = httpGetJson(BILI_API + "/x/web-interface/wbi/search/type?search_type=video&keyword=" + enc(bvid) + "&page=1");
        JSONArray results = searchEnv.optJSONObject("data") != null ? searchEnv.optJSONObject("data").optJSONArray("result") : null;
        if (results != null) {
            for (int i = 0; i < results.length(); i++) {
                JSONObject item = results.optJSONObject(i);
                if (item != null && bvid.equalsIgnoreCase(item.optString("bvid"))) {
                    return item.optLong("aid", 0);
                }
            }
        }
        return 0;
    }

    private void handleDanmaku(String bvid, Map<String, String> query, OutputStream out) throws Exception {
        long cid = parseLong(query.get("cid"), 0);
        if (cid <= 0) {
            writeError(out, 400, "BAD_REQUEST", "无效的 cid");
            return;
        }
        String cacheKey = "dm:" + cid;
        String cached = getCache(cacheKey);
        if (cached != null) {
            JSONObject obj = new JSONObject(cached);
            obj.put("cached", true);
            writeJson(out, 200, obj.toString());
            return;
        }

        HttpURLConnection conn = (HttpURLConnection) new URL(BILI_API + "/x/v1/dm/list.so?oid=" + cid).openConnection();
        conn.setRequestProperty("User-Agent", UA);
        conn.setRequestProperty("Referer", REFERER);
        conn.setConnectTimeout(10000);
        conn.setReadTimeout(12000);
        byte[] raw = readAll(conn.getInputStream());
        conn.disconnect();

        String xml;
        try {
            Inflater inflater = new Inflater(true);
            InflaterInputStream iis = new InflaterInputStream(new java.io.ByteArrayInputStream(raw), inflater);
            xml = new String(readAll(iis), StandardCharsets.UTF_8);
            inflater.end();
        } catch (Exception e) {
            xml = new String(raw, StandardCharsets.UTF_8);
        }

        List<JSONObject> dmList = new ArrayList<>();
        Matcher m = DM_PATTERN.matcher(xml);
        while (m.find()) {
            String[] attrs = m.group(1).split(",");
            if (attrs.length < 4) continue;
            JSONObject item = new JSONObject();
            double time = 0;
            try {
                time = Double.parseDouble(attrs[0]);
            } catch (Exception ignored) {
            }
            int colorInt = (int) parseLong(attrs[3], 16777215);
            String colorHex = String.format(Locale.ROOT, "#%06x", colorInt & 0xFFFFFF);
            item.put("id", attrs.length > 7 ? attrs[7] : String.valueOf(dmList.size()));
            item.put("time", time);
            item.put("mode", (int) parseLong(attrs[1], 1));
            item.put("font_size", (int) parseLong(attrs[2], 25));
            item.put("color", colorHex);
            item.put("text", xmlUnescape(m.group(2)));
            item.put("ctime", attrs.length > 4 ? parseLong(attrs[4], 0) : 0);
            dmList.add(item);
        }
        dmList.sort(Comparator.comparingDouble(o -> o.optDouble("time", 0)));
        JSONArray items = new JSONArray();
        for (JSONObject d : dmList) items.put(d);

        JSONObject res = new JSONObject();
        res.put("bvid", bvid);
        res.put("cid", cid);
        res.put("total_count", items.length());
        res.put("items", items);
        res.put("source_endpoint", "/x/v1/dm/list.so");
        res.put("cached", false);
        putCache(cacheKey, res.toString(), 300_000L);
        writeJson(out, 200, res.toString());
    }

    private JSONObject normalizeVideo(JSONObject raw) throws JSONException {
        if (raw == null) return null;
        String bvid = raw.optString("bvid", "");
        if (bvid.isEmpty()) return null;
        JSONObject owner = raw.optJSONObject("owner");
        JSONObject stat = raw.optJSONObject("stat");
        JSONObject v = new JSONObject();
        v.put("bvid", bvid);
        v.put("title", raw.optString("title", "").trim());
        v.put("cover", normalizeHttps(raw.optString("pic", "")));
        v.put("duration_secs", raw.optLong("duration", 0));
        v.put("author_mid", owner != null ? owner.optLong("mid", 0) : 0);
        v.put("author_name", owner != null ? owner.optString("name", "") : "");
        if (owner != null && !owner.optString("face", "").isEmpty()) {
            v.put("author_face", normalizeHttps(owner.optString("face")));
        }
        v.put("view_count", stat != null ? stat.optLong("view", 0) : 0);
        v.put("danmaku_count", stat != null ? stat.optLong("danmaku", 0) : 0);
        v.put("published_at", raw.optLong("pubdate", 0));
        Object reason = raw.opt("rcmd_reason");
        if (reason instanceof JSONObject) {
            String c = ((JSONObject) reason).optString("content", "").trim();
            if (!c.isEmpty()) v.put("reason", c);
        } else if (reason instanceof String) {
            String c = ((String) reason).trim();
            if (!c.isEmpty()) v.put("reason", c);
        }
        return v;
    }

    private JSONObject normalizeComment(JSONObject r, boolean pinned) throws JSONException {
        JSONObject member = r.optJSONObject("member");
        JSONObject content = r.optJSONObject("content");
        JSONObject ctrl = r.optJSONObject("reply_control");
        JSONObject item = new JSONObject();
        item.put("rpid", String.valueOf(r.optLong("rpid", 0)));
        item.put("mid", member != null ? member.optLong("mid", 0) : 0);
        item.put("uname", member != null ? member.optString("uname", "") : "");
        item.put("avatar", member != null ? normalizeHttps(member.optString("avatar", "")) : "");
        JSONObject lv = member != null ? member.optJSONObject("level_info") : null;
        item.put("level", lv != null ? lv.optInt("current_level", 0) : 0);
        item.put("message", content != null ? content.optString("message", "") : "");
        item.put("like", r.optLong("like", 0));
        item.put("rcount", r.optLong("rcount", 0));
        item.put("ctime", r.optLong("ctime", 0));
        if (ctrl != null && !ctrl.optString("time_desc", "").isEmpty()) {
            item.put("time_desc", ctrl.optString("time_desc"));
        }
        item.put("is_pinned", pinned);
        JSONArray subs = new JSONArray();
        JSONArray rawSubs = r.optJSONArray("replies");
        if (rawSubs != null) {
            for (int i = 0; i < rawSubs.length(); i++) {
                JSONObject s = rawSubs.optJSONObject(i);
                if (s != null) subs.put(normalizeComment(s, false));
            }
        }
        item.put("sub_replies", subs);
        return item;
    }

    private void serveAsset(String path, OutputStream out) throws IOException {
        String clean = path;
        if (clean.isEmpty() || "/".equals(clean)) clean = "/index.html";
        if (clean.contains("..")) {
            writeError(out, 400, "BAD_REQUEST", "Invalid path");
            return;
        }
        String assetPath = "web" + clean;
        byte[] data;
        try (InputStream is = assets.open(assetPath)) {
            data = readAll(is);
        } catch (IOException e) {
            // SPA fallback to index.html
            try (InputStream is = assets.open("web/index.html")) {
                data = readAll(is);
                clean = "/index.html";
            } catch (IOException ex) {
                writeResponse(out, 404, "Not Found", "text/plain", "Not Found".getBytes(StandardCharsets.UTF_8), null);
                return;
            }
        }
        writeResponse(out, 200, "OK", guessMime(clean), data, "public, max-age=300");
    }

    private JSONObject httpGetJson(String urlStr) throws IOException, JSONException {
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        conn.setRequestMethod("GET");
        conn.setConnectTimeout(10000);
        conn.setReadTimeout(12000);
        conn.setRequestProperty("User-Agent", UA);
        conn.setRequestProperty("Referer", REFERER);
        conn.setRequestProperty("Accept", "application/json");
        conn.setRequestProperty("Accept-Encoding", "gzip");
        String cookie = getCookie();
        if (!cookie.isEmpty()) {
            conn.setRequestProperty("Cookie", cookie);
        }
        int code = conn.getResponseCode();
        InputStream in = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
        if (in == null) {
            conn.disconnect();
            throw new IOException("Empty response HTTP " + code);
        }
        String enc = conn.getContentEncoding();
        if (enc != null && enc.toLowerCase(Locale.ROOT).contains("gzip")) {
            in = new GZIPInputStream(in);
        }
        String text = new String(readAll(in), StandardCharsets.UTF_8);
        conn.disconnect();
        return new JSONObject(text);
    }

    private boolean isAllowedMediaHost(String urlStr) {
        try {
            URI uri = URI.create(urlStr);
            String host = uri.getHost();
            if (host == null) return false;
            String lower = host.toLowerCase(Locale.ROOT);
            for (String s : ALLOWED_MEDIA_SUFFIXES) {
                if (lower.endsWith(s)) return true;
            }
        } catch (Exception ignored) {
        }
        return false;
    }

    private int categoryRid(String category) {
        switch (category) {
            case "knowledge": return 36;
            case "tech": return 188;
            case "anime": return 1;
            case "music": return 3;
            case "game": return 4;
            case "cine": return 181;
            case "life": return 160;
            case "doc": return 177;
            case "food": return 211;
            case "sports": return 234;
            case "fashion": return 155;
            default: return -1;
        }
    }

    private String qualityLabel(int qn) {
        switch (qn) {
            case 127: return "8K 超高清";
            case 120: return "4K 超清";
            case 116: return "1080P 60帧";
            case 112: return "1080P 高码率";
            case 80: return "1080P 高清";
            case 74: return "720P 60帧";
            case 64: return "720P 高清";
            case 32: return "480P 清晰";
            case 16: return "360P 流畅";
            default: return "标准画质";
        }
    }

    private String getCookie() {
        return prefs.getString("bilibili_cookie", "").trim();
    }

    private boolean hasCommentCookie() {
        String c = getCookie();
        return c.contains("SESSDATA=") && c.contains("bili_jct=");
    }

    private String getCache(String key) {
        CacheEntry e = cache.get(key);
        if (e == null) return null;
        if (System.currentTimeMillis() > e.expiresAtMs) {
            cache.remove(key);
            return null;
        }
        return e.json;
    }

    private void putCache(String key, String json, long ttlMs) {
        cache.put(key, new CacheEntry(json, ttlMs));
    }

    private static String normalizeHttps(String url) {
        if (url == null) return "";
        String u = url.trim();
        if (u.startsWith("//")) return "https:" + u;
        if (u.startsWith("http://")) return "https://" + u.substring("http://".length());
        return u;
    }

    private static String stripHtml(String s) {
        if (s == null) return "";
        return xmlUnescape(TAG_PATTERN.matcher(s).replaceAll(""));
    }

    private static String xmlEsc(String s) {
        if (s == null) return "";
        return s.replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace("\"", "&quot;")
                .replace("'", "&apos;");
    }

    private static String xmlUnescape(String s) {
        if (s == null) return "";
        return s.replace("&quot;", "\"")
                .replace("&apos;", "'")
                .replace("&#39;", "'")
                .replace("&lt;", "<")
                .replace("&gt;", ">")
                .replace("&amp;", "&");
    }

    private static long parseDurationString(String raw) {
        if (raw == null || raw.isEmpty()) return 0;
        String[] parts = raw.trim().split(":");
        long total = 0;
        for (String p : parts) {
            total = total * 60 + parseLong(p, 0);
        }
        return total;
    }

    private static long parseLong(String s, long fallback) {
        if (s == null || s.trim().isEmpty()) return fallback;
        try {
            return Long.parseLong(s.trim());
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    private static String enc(String s) {
        try {
            return URLEncoder.encode(s, "UTF-8");
        } catch (Exception e) {
            return s;
        }
    }

    private static Map<String, String> parseQuery(String raw) {
        Map<String, String> map = new HashMap<>();
        if (raw == null || raw.isEmpty()) return map;
        for (String pair : raw.split("&")) {
            int idx = pair.indexOf('=');
            try {
                if (idx > 0) {
                    map.put(
                            URLDecoder.decode(pair.substring(0, idx), "UTF-8"),
                            URLDecoder.decode(pair.substring(idx + 1), "UTF-8")
                    );
                }
            } catch (Exception ignored) {
            }
        }
        return map;
    }

    private static String readLine(InputStream in) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        int b;
        while ((b = in.read()) != -1) {
            if (b == '\n') break;
            if (b != '\r') buf.write(b);
        }
        if (b == -1 && buf.size() == 0) return null;
        return new String(buf.toByteArray(), StandardCharsets.ISO_8859_1);
    }

    private static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) != -1) {
            out.write(buf, 0, n);
        }
        return out.toByteArray();
    }

    private static void writeJson(OutputStream out, int status, String json) throws IOException {
        writeResponse(out, status, status == 200 ? "OK" : "Error", "application/json; charset=utf-8", json.getBytes(StandardCharsets.UTF_8), "no-store");
    }

    private static void writeError(OutputStream out, int status, String code, String message) throws IOException {
        try {
            JSONObject body = new JSONObject();
            JSONObject err = new JSONObject();
            err.put("code", code);
            err.put("message", message);
            body.put("error", err);
            writeJson(out, status, body.toString());
        } catch (JSONException e) {
            writeResponse(out, status, "Error", "text/plain", message.getBytes(StandardCharsets.UTF_8), "no-store");
        }
    }

    private static void writeResponse(
            OutputStream out,
            int status,
            String reason,
            String contentType,
            byte[] body,
            String cacheControl
    ) throws IOException {
        StringBuilder hdr = new StringBuilder();
        hdr.append("HTTP/1.1 ").append(status).append(" ").append(reason).append("\r\n");
        hdr.append("Content-Type: ").append(contentType).append("\r\n");
        hdr.append("Content-Length: ").append(body.length).append("\r\n");
        if (cacheControl != null) {
            hdr.append("Cache-Control: ").append(cacheControl).append("\r\n");
        }
        hdr.append("Access-Control-Allow-Origin: *\r\n");
        hdr.append("Connection: close\r\n\r\n");
        out.write(hdr.toString().getBytes(StandardCharsets.ISO_8859_1));
        if (body.length > 0) {
            out.write(body);
        }
        out.flush();
    }

    private static String guessMime(String path) {
        String lower = path.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".html")) return "text/html; charset=utf-8";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "application/javascript; charset=utf-8";
        if (lower.endsWith(".css")) return "text/css; charset=utf-8";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".json")) return "application/json; charset=utf-8";
        if (lower.endsWith(".ico")) return "image/x-icon";
        if (lower.endsWith(".woff2")) return "font/woff2";
        return "application/octet-stream";
    }
}
