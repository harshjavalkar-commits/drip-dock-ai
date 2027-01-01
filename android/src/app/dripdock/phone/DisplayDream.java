package app.dripdock.phone;

import android.graphics.Color;
import android.os.Handler;
import android.os.Looper;
import android.service.dreams.DreamService;
import android.view.Gravity;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import android.widget.TextView;

/**
 * Today's fit as Android's screen saver. The person picks it once in the phone's settings, and
 * Android then shows it whenever the phone is charging or docked. A touch ends it.
 */
public final class DisplayDream extends DreamService {
    private WebView page;
    private int restarts;

    @Override
    public void onAttachedToWindow() {
        super.onAttachedToWindow();
        setInteractive(false);
        setFullscreen(true);
        setScreenBright(true);
        show();
    }

    private void show() {
        page = Page.create(this, Color.BLACK, new Page.Client(this) {
            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                // The page goes to the sign-in screen by itself when nobody is signed in.
                if (android.net.Uri.parse(url).getPath().startsWith("/auth")) explain();
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                // Android may end the page to free memory. Start it again, but not for ever.
                close();
                if (restarts++ < 5) show();
                else finish();
                return true;
            }
        });
        setContentView(page);
        page.loadUrl(Page.HOME + "today?screensaver");
    }

    private void explain() {
        // Not from inside the page's own callback, because this removes the page.
        new Handler(Looper.getMainLooper()).post(new Runnable() {
            @Override
            public void run() {
                TextView text = new TextView(DisplayDream.this);
                text.setText(R.string.sign_in_first);
                text.setTextColor(0xffb8b2a7);
                text.setBackgroundColor(Color.BLACK);
                text.setTextSize(20);
                text.setGravity(Gravity.CENTER);
                text.setPadding(80, 80, 80, 80);
                setContentView(text);
                close();
            }
        });
    }

    private void close() {
        if (page != null) page.destroy();
        page = null;
    }

    @Override
    public void onDetachedFromWindow() {
        close();
        super.onDetachedFromWindow();
    }
}
