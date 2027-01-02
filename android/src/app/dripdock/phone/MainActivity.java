package app.dripdock.phone;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.Toast;
import java.io.IOException;
import java.io.OutputStream;
import org.json.JSONObject;

/** The app itself: DripDock's screens, plus the few things a web page can't do on Android. */
public final class MainActivity extends Activity {
    private static final int PICK_PHOTOS = 1;
    /** The page reaches up behind the status bar, which has dark icons. */
    private static final int EDGE = View.SYSTEM_UI_FLAG_LAYOUT_STABLE
            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
            | View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
            | (Build.VERSION.SDK_INT >= 27 ? View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : 0);
    private WebView page;
    /** The page has a dark picture behind the status bar. Only touched by the UI thread. */
    private boolean lightIcons;
    private boolean display;
    private ValueCallback<Uri[]> waiting;
    private Uri camera;
    /** Height of the status bar in the page's own pixels. The page draws underneath it. */
    private volatile float top;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        // A first guess, so that the page is right from its first frame. The real one follows.
        int id = getResources().getIdentifier("status_bar_height", "dimen", "android");
        if (id != 0) top = getResources().getDimension(id) / getResources().getDisplayMetrics().density;
        getWindow().getDecorView().setSystemUiVisibility(EDGE);
        open(saved);
    }

    private void open(Bundle saved) {
        page = Page.create(this, getColor(R.color.paper), new Page.Client(this) {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (Page.isOurs(request.getUrl())) return false;
                browse(request.getUrl());
                return true;
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                // Android may end the page to free memory. Start it again instead of crashing.
                view.destroy();
                open(null);
                return true;
            }
        });
        page.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(
                    WebView view, ValueCallback<Uri[]> done, FileChooserParams params) {
                return choose(done, params);
            }
        });
        page.addJavascriptInterface(new Bridge(), "DripDockApp");
        page.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(
                    String url, String agent, String disposition, String type, long length) {
                // Only the page itself can read a blob: address, so it hands the picture over.
                if (url.startsWith("blob:"))
                    page.evaluateJavascript(
                            "(async (u) => { const b = await (await fetch(u)).blob();"
                                    + "const r = new FileReader(); r.onload = () => DripDockApp.save("
                                    + "document.querySelector(`a[download][href=\"${u}\"]`)?.download || 'DripDock.png',"
                                    + "b.type, r.result.split(',')[1]); r.readAsDataURL(b); })("
                                    + JSONObject.quote(url)
                                    + ")",
                            null);
            }
        });
        FrameLayout frame = new FrameLayout(this);
        frame.addView(page);
        frame.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override
            public WindowInsets onApplyWindowInsets(View view, WindowInsets insets) {
                // The bottom also holds the keyboard, which has to push the page up.
                view.setPadding(
                        insets.getSystemWindowInsetLeft(),
                        0,
                        insets.getSystemWindowInsetRight(),
                        insets.getSystemWindowInsetBottom());
                top = insets.getSystemWindowInsetTop()
                        / getResources().getDisplayMetrics().density;
                page.evaluateJavascript(
                        "document.documentElement?.style.setProperty('--inset-top', '" + top + "px')",
                        null);
                return insets.consumeSystemWindowInsets();
            }
        });
        setContentView(frame);
        if (saved == null || page.restoreState(saved) == null) page.loadUrl(Page.HOME);
    }

    private void browse(Uri uri) {
        if (!"https".equals(uri.getScheme()) && !"mailto".equals(uri.getScheme())) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException none) {
            // No browser on this phone.
        }
    }

    private boolean choose(
            ValueCallback<Uri[]> done, WebChromeClient.FileChooserParams params) {
        if (waiting != null) waiting.onReceiveValue(null);
        waiting = done;
        camera = null;
        Intent intent;
        // Before Android 10, saving a photo first needs a storage permission. Offer the gallery.
        if (params.isCaptureEnabled() && Build.VERSION.SDK_INT >= 29) {
            ContentValues photo = new ContentValues();
            photo.put(MediaStore.Images.Media.DISPLAY_NAME, "DripDock-" + System.currentTimeMillis() + ".jpg");
            photo.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
            camera = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, photo);
            intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            intent.putExtra(MediaStore.EXTRA_OUTPUT, camera);
            intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        } else {
            intent = new Intent(Intent.ACTION_GET_CONTENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("image/*");
            intent.putExtra(
                    Intent.EXTRA_ALLOW_MULTIPLE,
                    params.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE);
        }
        try {
            startActivityForResult(intent, PICK_PHOTOS);
        } catch (ActivityNotFoundException none) {
            finishChoosing(null);
        }
        return true;
    }

    private void finishChoosing(Uri[] photos) {
        if (photos == null && camera != null) getContentResolver().delete(camera, null, null);
        camera = null;
        if (waiting != null) waiting.onReceiveValue(photos);
        waiting = null;
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request != PICK_PHOTOS) return;
        Uri[] photos = null;
        if (result == RESULT_OK && camera != null) {
            photos = new Uri[] {camera};
        } else if (result == RESULT_OK && data != null) {
            ClipData many = data.getClipData();
            if (many != null) {
                photos = new Uri[many.getItemCount()];
                for (int i = 0; i < photos.length; i++) photos[i] = many.getItemAt(i).getUri();
            } else if (data.getData() != null) {
                photos = new Uri[] {data.getData()};
            }
        }
        finishChoosing(photos);
    }

    @Override
    public void onBackPressed() {
        // The page closes what is open, or goes back. It answers false where the app should end.
        page.evaluateJavascript(
                "window.dripdockBack ? window.dripdockBack() : null",
                new ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String used) {
                        if ("true".equals(used)) return;
                        if (!"false".equals(used) && page.canGoBack()) page.goBack();
                        else leave();
                    }
                });
    }

    private int edge() {
        return lightIcons ? EDGE & ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR : EDGE;
    }

    private void leave() {
        super.onBackPressed();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        page.saveState(out);
    }

    @Override
    protected void onPause() {
        super.onPause();
        page.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        page.onResume();
    }

    @Override
    protected void onDestroy() {
        page.destroy();
        super.onDestroy();
    }

    /** What the page may ask for. Only DripDock's own screens run here; see src/lib/native.ts. */
    private final class Bridge {
        @JavascriptInterface
        public void display(final boolean on) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    int keep = WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON;
                    if (on) getWindow().addFlags(keep);
                    else getWindow().clearFlags(keep);
                    display = on;
                    getWindow().getDecorView().setSystemUiVisibility(on
                            ? View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                                    | View.SYSTEM_UI_FLAG_FULLSCREEN
                                    | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            : edge());
                }
            });
        }

        /** Light icons in the status bar, for a dark picture behind them. */
        @JavascriptInterface
        public void lightIcons(final boolean on) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    lightIcons = on;
                    if (!display) getWindow().getDecorView().setSystemUiVisibility(edge());
                }
            });
        }

        /** Room that the status bar takes at the top, in the page's own pixels. */
        @JavascriptInterface
        public float top() {
            return top;
        }

        /** A light tap under the finger, unless the person turned touch feedback off. */
        @JavascriptInterface
        public void tick() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    page.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
                }
            });
        }

        @JavascriptInterface
        public void openScreenSaver() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        startActivity(new Intent(Settings.ACTION_DREAM_SETTINGS));
                    } catch (ActivityNotFoundException none) {
                        tell(R.string.no_screen_saver);
                    }
                }
            });
        }

        /** Opens Android's share sheet for a picture the page made. */
        @JavascriptInterface
        public void share(String name, String type, String data) {
            final Intent send = new Intent(Intent.ACTION_SEND);
            try {
                Uri picture = SharedPicture.put(MainActivity.this, name, Base64.decode(data, Base64.DEFAULT));
                send.setType(type);
                send.putExtra(Intent.EXTRA_STREAM, picture);
                send.setClipData(ClipData.newRawUri(null, picture)); // Also gives the chooser its preview.
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (IOException full) {
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        tell(R.string.not_shared);
                    }
                });
                return;
            }
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    startActivity(Intent.createChooser(send, null));
                }
            });
        }

        @JavascriptInterface
        public void save(String name, String type, String data) {
            boolean done = false;
            if (Build.VERSION.SDK_INT >= 29) {
                ContentValues file = new ContentValues();
                file.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                file.put(MediaStore.MediaColumns.MIME_TYPE, type);
                file.put("relative_path", Environment.DIRECTORY_DOWNLOADS);
                Uri target = getContentResolver()
                        .insert(Uri.parse("content://media/external/downloads"), file);
                if (target != null)
                    try (OutputStream out = getContentResolver().openOutputStream(target)) {
                        out.write(Base64.decode(data, Base64.DEFAULT));
                        done = true;
                    } catch (IOException failed) {
                        getContentResolver().delete(target, null, null);
                    }
            }
            final int message = done ? R.string.saved : R.string.not_saved;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    tell(message);
                }
            });
        }

        private void tell(int message) {
            Toast.makeText(MainActivity.this, message, Toast.LENGTH_LONG).show();
        }
    }
}
