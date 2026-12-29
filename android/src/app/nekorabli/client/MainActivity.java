package app.nekorabli.client;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.ConsoleMessage;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.io.PrintWriter;
import java.io.StringWriter;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

public class MainActivity extends Activity {
    private static final String APP_HOST = "nekorabli.local";
    private static final String APP_ORIGIN = "https://" + APP_HOST;
    private static final String APP_VERSION = "v0.7.0";
    private static final String PREFS_NAME = "nekorabli_prefs";
    private static final String KEY_LAST_CRASH = "last_crash_trace";

    private FrameLayout rootLayout;
    private WebView webView;
    private LinearLayout loadingOverlay;
    private View customView;
    private WebChromeClient.CustomViewCallback customViewCallback;
    private LocalProxyServer proxyEngine;
    private SharedPreferences prefs;
    private int originalOrientation;
    private volatile boolean destroyed;
    private volatile boolean appMounted;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final List<String> diagLogs = Collections.synchronizedList(new ArrayList<>());

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        installCrashRecorder();

        rootLayout = new FrameLayout(this);
        rootLayout.setBackgroundColor(Color.parseColor("#0F1113"));
        rootLayout.setFitsSystemWindows(true);
        setContentView(rootLayout);
        configureSystemBarsSafe();

        String lastCrash = prefs.getString(KEY_LAST_CRASH, null);
        if (lastCrash != null && !lastCrash.isEmpty()) {
            showDiagnosticScreen("检测到上次启动异常（" + APP_VERSION + "）", lastCrash, true);
            return;
        }

        startApp();
    }

    private void addLog(String msg) {
        if (diagLogs.size() < 60) {
            diagLogs.add(msg);
        }
    }

    private void installCrashRecorder() {
        final Thread.UncaughtExceptionHandler previous = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, throwable) -> {
            try {
                String trace = formatThrowable("Thread: " + thread.getName(), throwable);
                prefs.edit().putString(KEY_LAST_CRASH, trace).commit();
            } catch (Throwable ignored) {
            }
            if (previous != null) {
                previous.uncaughtException(thread, throwable);
            }
        });
    }

    private void startApp() {
        rootLayout.removeAllViews();
        diagLogs.clear();
        appMounted = false;
        mainHandler.removeCallbacksAndMessages(null);

        proxyEngine = new LocalProxyServer(getAssets(), prefs);
        try {
            initWebView();
        } catch (Throwable t) {
            showDiagnosticScreen("初始化 WebView 失败（" + APP_VERSION + "）", formatThrowable("initWebView", t), true);
            return;
        }

        // Native loading overlay sits over WebView until React mounts cleanly.
        loadingOverlay = buildLoadingOverlay();
        rootLayout.addView(loadingOverlay, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        scheduleMountChecks();
    }

    private LinearLayout buildLoadingOverlay() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setBackgroundColor(Color.parseColor("#0F1113"));
        box.setPadding(48, 48, 48, 48);

        TextView brand = new TextView(this);
        brand.setText("Nekorabli");
        brand.setTextColor(Color.parseColor("#2DD4BF"));
        brand.setTextSize(26);
        brand.setTypeface(Typeface.DEFAULT_BOLD);
        brand.setGravity(Gravity.CENTER);
        box.addView(brand);

        TextView subtitle = new TextView(this);
        subtitle.setText(APP_VERSION + " · 正在加载界面...");
        subtitle.setTextColor(Color.parseColor("#A1A1AA"));
        subtitle.setTextSize(13);
        subtitle.setPadding(0, 16, 0, 36);
        subtitle.setGravity(Gravity.CENTER);
        box.addView(subtitle);

        ProgressBar spinner = new ProgressBar(this);
        box.addView(spinner);
        return box;
    }

    private void scheduleMountChecks() {
        int[] delaysMs = {400, 1200, 2500, 5000};
        for (int i = 0; i < delaysMs.length; i++) {
            final boolean isFinal = (i == delaysMs.length - 1);
            mainHandler.postDelayed(() -> {
                if (destroyed || appMounted) return;
                checkRootMounted(isFinal);
            }, delaysMs[i]);
        }
    }

    private void initWebView() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT) {
            WebView.setWebContentsDebuggingEnabled(true);
        }

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#0F1113"));
        rootLayout.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setUseWideViewPort(false);
        settings.setLoadWithOverviewMode(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        webView.setInitialScale(0);

        addLog("Mode: shouldInterceptRequest (" + APP_ORIGIN + ")");
        addLog("UA: " + settings.getUserAgentString());

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri != null && APP_HOST.equalsIgnoreCase(uri.getHost())) {
                    String path = uri.getPath();
                    String query = uri.getEncodedQuery();
                    return proxyEngine.interceptRequest(
                            request.getMethod(),
                            path == null ? "/" : path,
                            query == null ? "" : query,
                            request.getRequestHeaders()
                    );
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri == null) return false;
                String host = uri.getHost();
                if (APP_HOST.equalsIgnoreCase(host)) {
                    return false;
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception ignored) {
                }
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    addLog("WEB_ERR " + (request.isForMainFrame() ? "[MAIN] " : "[SUB] ")
                            + request.getUrl() + " -> " + error.getErrorCode() + " " + error.getDescription());
                }
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse errorResponse) {
                addLog("HTTP_ERR " + errorResponse.getStatusCode() + " " + request.getUrl());
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                addLog("RENDER_GONE");
                showDiagnosticScreen("WebView 渲染进程已退出", buildDiagnosticText(), true);
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                addLog("PAGE_FINISHED " + url);
                if (!appMounted) {
                    checkRootMounted(false);
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage cm) {
                if (cm.messageLevel() == ConsoleMessage.MessageLevel.ERROR
                        || cm.messageLevel() == ConsoleMessage.MessageLevel.WARNING) {
                    addLog("JS_" + cm.messageLevel() + " " + cm.message()
                            + " (" + cm.sourceId() + ":" + cm.lineNumber() + ")");
                }
                return true;
            }

            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (customView != null) {
                    callback.onCustomViewHidden();
                    return;
                }
                customView = view;
                customViewCallback = callback;
                originalOrientation = getRequestedOrientation();
                webView.setVisibility(View.GONE);
                rootLayout.addView(customView, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                ));
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                try {
                    getWindow().getDecorView().setSystemUiVisibility(
                            View.SYSTEM_UI_FLAG_FULLSCREEN
                                    | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                                    | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    );
                } catch (Throwable ignored) {
                }
            }

            @Override
            public void onHideCustomView() {
                if (customView == null) return;
                rootLayout.removeView(customView);
                customView = null;
                if (customViewCallback != null) {
                    customViewCallback.onCustomViewHidden();
                    customViewCallback = null;
                }
                webView.setVisibility(View.VISIBLE);
                setRequestedOrientation(originalOrientation);
                try {
                    getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_VISIBLE);
                } catch (Throwable ignored) {
                }
            }
        });

        webView.loadUrl(APP_ORIGIN + "/");
    }

    private void checkRootMounted(boolean showDiagIfEmpty) {
        if (destroyed || webView == null || appMounted) return;
        try {
            webView.evaluateJavascript(
                    "(function(){var r=document.getElementById('root');return r?r.innerHTML.length:-1;})()",
                    value -> {
                        if (destroyed || appMounted) return;
                        int len = -1;
                        try {
                            len = Integer.parseInt(value.replace("\"", "").trim());
                        } catch (Exception ignored) {
                        }
                        if (len > 0) {
                            appMounted = true;
                            if (loadingOverlay != null) {
                                loadingOverlay.setVisibility(View.GONE);
                                rootLayout.removeView(loadingOverlay);
                                loadingOverlay = null;
                            }
                        } else if (showDiagIfEmpty) {
                            addLog("ROOT_HTML_LEN=" + value);
                            showDiagnosticScreen("页面未正常渲染（" + APP_VERSION + "）", buildDiagnosticText(), true);
                        }
                    }
            );
        } catch (Throwable t) {
            addLog("EVAL_ERR " + t.getMessage());
            if (showDiagIfEmpty) {
                showDiagnosticScreen("页面脚本检查失败（" + APP_VERSION + "）", buildDiagnosticText(), true);
            }
        }
    }

    private String buildDiagnosticText() {
        StringBuilder sb = new StringBuilder();
        sb.append("App: Nekorabli ").append(APP_VERSION).append("\n");
        sb.append("Android SDK: ").append(Build.VERSION.SDK_INT)
                .append(" (").append(Build.MANUFACTURER).append(" ").append(Build.MODEL).append(")\n");
        sb.append("Logs:\n");
        synchronized (diagLogs) {
            for (String line : diagLogs) {
                sb.append("- ").append(line).append("\n");
            }
        }
        return sb.toString();
    }

    private void configureSystemBarsSafe() {
        try {
            Window window = getWindow();
            if (window == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                window.setStatusBarColor(Color.parseColor("#0F1113"));
                window.setNavigationBarColor(Color.parseColor("#0F1113"));
            }
        } catch (Throwable ignored) {
        }
    }

    private void showDiagnosticScreen(String titleText, String details, boolean allowContinue) {
        rootLayout.removeAllViews();

        LinearLayout container = new LinearLayout(this);
        container.setOrientation(LinearLayout.VERTICAL);
        container.setBackgroundColor(Color.parseColor("#0F1113"));
        container.setPadding(48, 72, 48, 48);

        TextView title = new TextView(this);
        title.setText(titleText);
        title.setTextColor(Color.parseColor("#F87171"));
        title.setTextSize(16);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        container.addView(title);

        LinearLayout btnRow = new LinearLayout(this);
        btnRow.setOrientation(LinearLayout.HORIZONTAL);
        btnRow.setPadding(0, 28, 0, 28);

        Button copyBtn = new Button(this);
        copyBtn.setText("复制诊断信息");
        copyBtn.setOnClickListener(v -> {
            try {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null) {
                    cm.setPrimaryClip(ClipData.newPlainText("Nekorabli Diagnostic", details));
                    Toast.makeText(this, "已复制到剪贴板", Toast.LENGTH_SHORT).show();
                }
            } catch (Throwable ignored) {
            }
        });
        btnRow.addView(copyBtn);

        if (allowContinue) {
            Button retryBtn = new Button(this);
            retryBtn.setText("重试启动");
            retryBtn.setOnClickListener(v -> {
                prefs.edit().remove(KEY_LAST_CRASH).apply();
                startApp();
            });
            btnRow.addView(retryBtn);
        }
        container.addView(btnRow);

        ScrollView scroll = new ScrollView(this);
        TextView body = new TextView(this);
        body.setText(details);
        body.setTextColor(Color.parseColor("#E4E4E7"));
        body.setTextSize(12);
        body.setTypeface(Typeface.MONOSPACE);
        body.setTextIsSelectable(true);
        scroll.addView(body);

        container.addView(scroll, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                1f
        ));

        rootLayout.addView(container, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));
    }

    private static String formatThrowable(String context, Throwable t) {
        StringWriter sw = new StringWriter();
        PrintWriter pw = new PrintWriter(sw);
        pw.println("App: Nekorabli " + APP_VERSION);
        pw.println("[" + context + "]");
        pw.println("Android SDK: " + Build.VERSION.SDK_INT + " (" + Build.MANUFACTURER + " " + Build.MODEL + ")");
        t.printStackTrace(pw);
        return sw.toString();
    }

    @Override
    public void onBackPressed() {
        if (customView != null && webView != null && webView.getWebChromeClient() != null) {
            webView.getWebChromeClient().onHideCustomView();
            return;
        }
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        super.onBackPressed();
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (webView != null) webView.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
    }

    @Override
    protected void onDestroy() {
        destroyed = true;
        mainHandler.removeCallbacksAndMessages(null);
        if (proxyEngine != null) {
            proxyEngine.stop();
        }
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
