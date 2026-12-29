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
import android.view.WindowInsetsController;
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
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.io.PrintWriter;
import java.io.StringWriter;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

public class MainActivity extends Activity {
    private static final String PREFS_NAME = "nekorabli_prefs";
    private static final String KEY_LAST_CRASH = "last_crash_trace";

    private FrameLayout rootLayout;
    private WebView webView;
    private View customView;
    private WebChromeClient.CustomViewCallback customViewCallback;
    private LocalProxyServer proxyServer;
    private SharedPreferences prefs;
    private int originalOrientation;
    private volatile boolean destroyed;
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
            showDiagnosticScreen("检测到上次启动异常，请截图或复制发给开发者：", lastCrash, true);
            return;
        }

        startAppAsync();
    }

    private void addLog(String msg) {
        if (diagLogs.size() < 40) {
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

    private void startAppAsync() {
        rootLayout.removeAllViews();
        diagLogs.clear();

        TextView loading = new TextView(this);
        loading.setText("Nekorabli 启动中...");
        loading.setTextColor(Color.parseColor("#D4D4D8"));
        loading.setTextSize(15);
        loading.setGravity(Gravity.CENTER);
        rootLayout.addView(loading, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        proxyServer = new LocalProxyServer(getAssets(), prefs);
        new Thread(() -> {
            try {
                final int port = proxyServer.start();
                addLog("Proxy started on 127.0.0.1:" + port);
                runOnUiThread(() -> {
                    if (destroyed) return;
                    try {
                        initWebView(port);
                    } catch (Throwable t) {
                        showDiagnosticScreen("初始化播放器界面失败", formatThrowable("WebView", t), false);
                    }
                });
            } catch (Throwable t) {
                runOnUiThread(() -> {
                    if (destroyed) return;
                    showDiagnosticScreen("启动本地代理服务失败", formatThrowable("LocalProxyServer", t), false);
                });
            }
        }, "nekorabli-proxy-init").start();
    }

    private void initWebView(int port) {
        rootLayout.removeAllViews();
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
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        }

        final String localOrigin = "http://127.0.0.1:" + port;
        addLog("Loading " + localOrigin + "/");
        addLog("UA: " + settings.getUserAgentString());

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri == null) return false;
                String host = uri.getHost();
                if ("127.0.0.1".equals(host) || "localhost".equals(host)) {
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
                mainHandler.postDelayed(() -> checkRootMounted(), 3000);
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

        webView.loadUrl(localOrigin + "/");
    }

    private void checkRootMounted() {
        if (destroyed || webView == null) return;
        try {
            webView.evaluateJavascript(
                    "(function(){var r=document.getElementById('root');return r?r.innerHTML.length:-1;})()",
                    value -> {
                        if (destroyed) return;
                        addLog("ROOT_HTML_LEN=" + value);
                        int len = -1;
                        try {
                            len = Integer.parseInt(value.replace("\"", "").trim());
                        } catch (Exception ignored) {
                        }
                        if (len <= 0) {
                            showDiagnosticScreen("页面未正常渲染（白屏/黑屏诊断）", buildDiagnosticText(), true);
                        }
                    }
            );
        } catch (Throwable t) {
            addLog("EVAL_ERR " + t.getMessage());
        }
    }

    private String buildDiagnosticText() {
        StringBuilder sb = new StringBuilder();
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
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                WindowInsetsController ctrl = window.getInsetsController();
                if (ctrl != null) {
                    ctrl.setSystemBarsAppearance(0, WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS);
                }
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
                startAppAsync();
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
        if (proxyServer != null) {
            proxyServer.stop();
        }
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
