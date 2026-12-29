package com.nebesnyi.pilot;

import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.IOException;
import java.io.InputStream;

public final class MainActivity extends Activity {
    private WebView game;

    private WebResourceResponse localAsset(String path) {
        if (path == null || path.contains("..")) return null;
        String mime = "application/octet-stream";
        String encoding = null;
        if (path.endsWith(".html")) { mime = "text/html"; encoding = "UTF-8"; }
        else if (path.endsWith(".js") || path.endsWith(".mjs")) { mime = "application/javascript"; encoding = "UTF-8"; }
        else if (path.endsWith(".css")) { mime = "text/css"; encoding = "UTF-8"; }
        else if (path.endsWith(".json")) { mime = "application/json"; encoding = "UTF-8"; }
        else if (path.endsWith(".glb")) mime = "model/gltf-binary";
        try {
            InputStream stream = getAssets().open(path);
            java.util.Map<String, String> headers = new java.util.HashMap<>();
            headers.put("Access-Control-Allow-Origin", "*");
            headers.put("Access-Control-Allow-Methods", "GET, OPTIONS");
            headers.put("Access-Control-Allow-Headers", "*");
            return new WebResourceResponse(mime, encoding, 200, "OK", headers, stream);
        } catch (IOException error) {
            return null;
        }
    }

    private WebResourceResponse intercept(Uri uri) {
        String host = uri.getHost();
        String path = uri.getPath();
        if ("appassets.androidplatform.net".equals(host) && path != null && path.startsWith("/assets/")) {
            return localAsset(path.substring("/assets/".length()));
        }
        if ("cdn.jsdelivr.net".equals(host) && path != null) {
            if ("/npm/three@0.149.0/build/three.min.js".equals(path)) {
                return localAsset("vendor/three.min.js");
            }
            if ("/npm/three@0.149.0/build/three.module.js".equals(path)) {
                return localAsset("vendor/three.module.js");
            }
            String jsmPrefix = "/npm/three@0.149.0/examples/jsm/";
            if (path.startsWith(jsmPrefix)) {
                return localAsset("vendor/jsm/" + path.substring(jsmPrefix.length()));
            }
        }
        return null;
    }

    @Override public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().getDecorView().setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        game = new WebView(this);
        game.getSettings().setJavaScriptEnabled(true);
        game.getSettings().setDomStorageEnabled(true);
        game.getSettings().setMediaPlaybackRequiresUserGesture(false);
        game.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                WebResourceResponse response = intercept(request.getUrl());
                return response != null ? response : super.shouldInterceptRequest(view, request);
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, String url) {
                WebResourceResponse response = intercept(Uri.parse(url));
                return response != null ? response : super.shouldInterceptRequest(view, url);
            }
        });
        game.setWebChromeClient(new WebChromeClient());
        setContentView(game);
        game.loadUrl("https://appassets.androidplatform.net/assets/index.html");
    }

    @Override public void onBackPressed() {
        if (game != null && game.canGoBack()) game.goBack();
        else super.onBackPressed();
    }

    @Override protected void onDestroy() {
        if (game != null) { game.destroy(); game = null; }
        super.onDestroy();
    }
}
