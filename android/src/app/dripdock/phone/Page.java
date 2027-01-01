package app.dripdock.phone;

import android.annotation.SuppressLint;
import android.content.Context;
import android.content.res.AssetManager;
import android.graphics.Color;
import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.HashMap;
import java.util.Map;

/**
 * A WebView that shows the app's own screens from inside the APK. They are served at a private
 * https address, so that the browser features they need are available and the app and the screen
 * saver share one sign-in. Any other address opens in the phone's browser.
 */
final class Page {
    /** Reserved by Google for content inside an app. It never reaches the network. */
    static final String HOST = "appassets.androidplatform.net";
    static final String HOME = "https://" + HOST + "/";

    private static final Map<String, String> TYPES = new HashMap<>();

    static {
        TYPES.put("html", "text/html");
        TYPES.put("js", "text/javascript");
        TYPES.put("css", "text/css");
        TYPES.put("json", "application/json");
        TYPES.put("webmanifest", "application/manifest+json");
        TYPES.put("wasm", "application/wasm");
        TYPES.put("png", "image/png");
        TYPES.put("svg", "image/svg+xml");
        TYPES.put("jpg", "image/jpeg");
        TYPES.put("webp", "image/webp");
        TYPES.put("ico", "image/x-icon");
        TYPES.put("woff", "font/woff");
        TYPES.put("woff2", "font/woff2");
    }

    private Page() {}

    @SuppressLint("SetJavaScriptEnabled")
    static WebView create(Context context, int background, Client client) {
        WebView view = new WebView(context);
        view.setBackgroundColor(background);
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        // The screens are laid out for the phone. The system's text size would break them.
        settings.setTextZoom(100);
        view.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
        view.setWebViewClient(client);
        return view;
    }

    static boolean isOurs(Uri uri) {
        return "https".equals(uri.getScheme()) && HOST.equals(uri.getHost());
    }

    static class Client extends WebViewClient {
        private final AssetManager assets;

        Client(Context context) {
            assets = context.getAssets();
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (!isOurs(uri)) return null;
            String path = uri.getPath() == null ? "" : uri.getPath().replaceFirst("^/+", "");
            String name = path.substring(path.lastIndexOf('/') + 1);
            // Addresses without a file name are screens, and index.html draws all of them.
            if (!name.contains(".")) path = "index.html";
            String end = path.substring(path.lastIndexOf('.') + 1);
            String type = TYPES.containsKey(end) ? TYPES.get(end) : "application/octet-stream";
            try {
                return new WebResourceResponse(
                        type,
                        type.startsWith("text/") ? "utf-8" : null,
                        200,
                        "OK",
                        new HashMap<String, String>(),
                        assets.open("www/" + path, AssetManager.ACCESS_STREAMING));
            } catch (IOException missing) {
                return new WebResourceResponse(
                        "text/plain",
                        "utf-8",
                        404,
                        "Not Found",
                        new HashMap<String, String>(),
                        new ByteArrayInputStream(new byte[0]));
            }
        }
    }
}
