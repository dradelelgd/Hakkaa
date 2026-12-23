package com.hakkaa.app;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.*;
import androidx.webkit.WebViewAssetLoader;
import java.io.*;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;

public class MainActivity extends Activity {
    private WebView web;
    private static final String[] ALLOWED = {"archive.org", "youtube.com"};

    static boolean allowed(String host) {
        if (host == null) return false;
        host = host.toLowerCase();
        for (String a : ALLOWED) if (host.equals(a) || host.endsWith("." + a)) return true;
        return false;
    }

    static WebResourceResponse proxy(String target) {
        try {
            Uri u = Uri.parse(target);
            if (!"https".equals(u.getScheme()) || !allowed(u.getHost()))
                return new WebResourceResponse("text/plain", "utf-8", 403, "Forbidden", null, new ByteArrayInputStream(new byte[0]));
            HttpURLConnection c = (HttpURLConnection) new URL(target).openConnection();
            c.setConnectTimeout(20000); c.setReadTimeout(25000);
            c.setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36");
            c.setRequestProperty("Accept-Language", "ar,en;q=0.8");
            c.setRequestProperty("Cookie", "CONSENT=YES+1; SOCS=CAI");
            int code = c.getResponseCode();
            InputStream in = code < 400 ? c.getInputStream() : c.getErrorStream();
            if (in == null) in = new ByteArrayInputStream(new byte[0]);
            String type = c.getContentType() == null ? "text/plain" : c.getContentType().split(";")[0];
            HashMap<String, String> h = new HashMap<>();
            h.put("Access-Control-Allow-Origin", "*");
            return new WebResourceResponse(type, "utf-8", code, code < 400 ? "OK" : "Error", h, in);
        } catch (Exception e) {
            return new WebResourceResponse("text/plain", "utf-8", 502, "Bad Gateway", null, new ByteArrayInputStream(new byte[0]));
        }
    }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        final WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .addPathHandler("/", new WebViewAssetLoader.AssetsPathHandler(this)).build();
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if ("appassets.androidplatform.net".equals(u.getHost())) {
                    String p = u.getPath();
                    if ("/api/fetch".equals(p)) return proxy(u.getQueryParameter("url"));
                    if ("/api/ping".equals(p))
                        return new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream("ok".getBytes()));
                    if ("/".equals(p)) return loader.shouldInterceptRequest(Uri.parse("https://appassets.androidplatform.net/index.html"));
                    return loader.shouldInterceptRequest(u);
                }
                return null;
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (!r.isForMainFrame()) return false;
                String h = r.getUrl().getHost();
                if ("appassets.androidplatform.net".equals(h)) return false;
                startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl())); // open outside links in browser/YouTube
                return true;
            }
        });
        setContentView(web);
        if (b != null) web.restoreState(b); else web.loadUrl("https://appassets.androidplatform.net/index.html");
    }

    @Override protected void onSaveInstanceState(Bundle o) { super.onSaveInstanceState(o); web.saveState(o); }
    // NOTE: we deliberately don't pause the WebView in onPause, so listening continues when you leave the app.
    @Override public void onBackPressed() {
        web.evaluateJavascript("(function(){var d=document.getElementById('details');if(d&&d.classList.contains('active')){document.getElementById('backBtn').click();return 1}return 0})()",
                r -> { if (!"1".equals(r)) moveTaskToBack(true); });
    }
}
