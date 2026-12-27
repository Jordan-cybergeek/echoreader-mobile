package za.co.echoreader.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ComponentName;
import android.content.Intent;
import android.content.ServiceConnection;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.Toast;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Phone shell for the live EchoReader app. It opens app.echoreadermobile.co.za in a
 * full-screen WebView, so every change published on that site shows in the app
 * without a new APK. The native voice bridge answers only that one host.
 */
public final class MainActivity extends Activity implements PlaybackService.Listener {
    private static final String LIVE_HOST = "app.echoreadermobile.co.za";
    private static final String START_URL = "https://" + LIVE_HOST + "/";
    private static final int PICK_FILE = 1701;
    private WebView reader;
    private volatile boolean destroyed;
    private boolean visible;
    private volatile PlaybackService playback;
    private boolean bound;
    private final ServiceConnection connection = new ServiceConnection() {
        @Override public void onServiceConnected(ComponentName name, IBinder binder) {
            playback = ((PlaybackService.LocalBinder)binder).service();
            playback.attach(MainActivity.this);
        }
        @Override public void onServiceDisconnected(ComponentName name) { playback = null; }
    };
    private ValueCallback<Uri[]> fileCallback;
    private BillingBridge billing;

    @Override public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(Color.rgb(5, 5, 7));
        getWindow().setNavigationBarColor(Color.rgb(5, 5, 7));
        reader = new WebView(this);
        reader.setBackgroundColor(Color.rgb(5, 5, 7));
        WebSettings settings = reader.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setSupportMultipleWindows(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        reader.addJavascriptInterface(new Bridge(), "EchoApp");
        billing = new BillingBridge(this, this::postBillingJs);
        reader.addJavascriptInterface(billing, "EchoBilling");
        billing.start();
        reader.setWebViewClient(new LiveClient());
        reader.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
                if (!liveOrigin(Uri.parse(url))) { result.cancel(); return true; }
                new AlertDialog.Builder(MainActivity.this).setMessage(message).setPositiveButton("OK", (dialog, which) -> result.confirm())
                    .setOnCancelListener(dialog -> result.cancel()).show();
                return true;
            }
            @Override public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
                if (!liveOrigin(Uri.parse(url))) { result.cancel(); return true; }
                new AlertDialog.Builder(MainActivity.this).setMessage(message).setPositiveButton("OK", (dialog, which) -> result.confirm())
                    .setNegativeButton("Cancel", (dialog, which) -> result.cancel()).setOnCancelListener(dialog -> result.cancel()).show();
                return true;
            }
            @Override public boolean onJsPrompt(WebView view, String url, String message, String value, JsPromptResult result) {
                if (!liveOrigin(Uri.parse(url))) { result.cancel(); return true; }
                EditText input = new EditText(MainActivity.this); input.setText(value == null ? "" : value); input.setSingleLine(true);
                input.setSelectAllOnFocus(true);
                new AlertDialog.Builder(MainActivity.this).setMessage(message).setView(input)
                    .setPositiveButton("Save", (dialog, which) -> result.confirm(input.getText().toString()))
                    .setNegativeButton("Cancel", (dialog, which) -> result.cancel()).setOnCancelListener(dialog -> result.cancel()).show();
                return true;
            }
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (!liveOrigin(Uri.parse(view.getUrl()))) { callback.onReceiveValue(null); return true; }
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                Set<String> types = new LinkedHashSet<>();
                for (String accept : params.getAcceptTypes()) {
                    for (String item : accept.split(",")) {
                        item = item.trim().toLowerCase(Locale.ROOT);
                        if (item.startsWith("image/")) types.add(item);
                        else if (item.equals(".pdf") || item.equals("application/pdf")) types.add("application/pdf");
                        else if (item.equals(".txt") || item.equals("text/plain")) types.add("text/plain");
                        else if (item.equals(".md") || item.equals(".markdown") || item.equals("text/markdown")) {
                            types.add("text/markdown"); types.add("text/plain"); types.add("application/octet-stream");
                        }
                    }
                }
                if (!types.isEmpty()) intent.putExtra(Intent.EXTRA_MIME_TYPES, types.toArray(new String[0]));
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                try { startActivityForResult(intent, PICK_FILE); }
                catch (RuntimeException error) {
                    fileCallback.onReceiveValue(null); fileCallback = null;
                    Toast.makeText(MainActivity.this, "No file picker is available on this phone.", Toast.LENGTH_LONG).show();
                }
                return true;
            }
        });
        // Keep the page below the status bar and above the phone buttons on every
        // screen shape. Android 15 draws apps edge to edge, so the shell adds the
        // system bar and cutout space itself.
        FrameLayout container = new FrameLayout(this);
        container.setBackgroundColor(Color.rgb(5, 5, 7));
        container.addView(reader, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        container.setOnApplyWindowInsetsListener((View view, WindowInsets insets) -> {
            int left, top, right, bottom;
            if (Build.VERSION.SDK_INT >= 30) {
                Insets bars = insets.getInsets(
                    WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                Insets keyboard = insets.getInsets(WindowInsets.Type.ime());
                left = bars.left; top = bars.top; right = bars.right;
                bottom = Math.max(bars.bottom, keyboard.bottom);
            } else {
                left = insets.getSystemWindowInsetLeft(); top = insets.getSystemWindowInsetTop();
                right = insets.getSystemWindowInsetRight(); bottom = insets.getSystemWindowInsetBottom();
            }
            view.setPadding(left, top, right, bottom);
            return insets;
        });
        setContentView(container);
        bound = bindService(new Intent(this, PlaybackService.class), connection, BIND_AUTO_CREATE);
        reader.loadUrl(START_URL);
    }

    private boolean liveOrigin(Uri uri) {
        return uri != null && "https".equalsIgnoreCase(uri.getScheme())
            && LIVE_HOST.equalsIgnoreCase(uri.getHost()) && (uri.getPort() == -1 || uri.getPort() == 443);
    }
    private boolean navigate(Uri uri) {
        if (liveOrigin(uri)) return false;
        if (uri != null && "https".equalsIgnoreCase(uri.getScheme())) {
            try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); } catch (RuntimeException ignored) { }
        }
        return true;
    }
    private static final String OFFLINE_PAGE =
        "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">"
        + "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1, viewport-fit=cover\">"
        + "<title>EchoReader is offline</title><style>html,body{margin:0;height:100%;background:#050507;color:#f4f2fa;"
        + "font:16px/1.6 system-ui,sans-serif}main{display:flex;flex-direction:column;justify-content:center;align-items:center;"
        + "min-height:100%;padding:32px;text-align:center;gap:14px}h1{font-size:22px;margin:0}"
        + "p{color:#a8a8b7;margin:0;max-width:32ch}a{margin-top:12px;padding:12px 22px;border-radius:999px;"
        + "background:#e024e8;color:#fff;text-decoration:none;font-weight:600}</style></head><body><main>"
        + "<h1>EchoReader needs the internet</h1><p>Connect to Wi-Fi or mobile data, then try again.</p>"
        + "<a href=\"" + START_URL + "\">Try again</a></main></body></html>";

    private final class LiveClient extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) { return navigate(request.getUrl()); }
        @Override public boolean shouldOverrideUrlLoading(WebView view, String url) { return navigate(Uri.parse(url)); }
        @Override public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) { handler.cancel(); }
        @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) view.loadDataWithBaseURL(null, OFFLINE_PAGE, "text/html", "UTF-8", null);
        }
        @Override public void onPageFinished(WebView view, String url) { if (liveOrigin(Uri.parse(url))) announcePlayback(); }
    }
    @Override public void onVoicesReady() { announcePlayback(); }
    @Override public void onPlaybackState(String json) {
        if (!visible || json == null || json.isEmpty()) return;
        // The service produced this JSON; it never includes executable book text.
        postJs("if(typeof window.echoNativeBookState==='function')window.echoNativeBookState(" + json + ");");
        try {
            JSONObject state = new JSONObject(json);
            if (!state.optString("bookId").startsWith("legacy:")) return;
            String token = state.optString("token"); String status = state.optString("state");
            if ("ended".equals(status) || "error".equals(status)) {
                String callback = "ended".equals(status) ? "echoTtsDone" : "echoTtsError";
                postJs("if(typeof window." + callback + "==='function')window." + callback + "(" + JSONObject.quote(token) + ");");
            } else if ("playing".equals(status)) {
                int offset = state.optInt("offset");
                postJs("if(typeof window.echoTtsRange==='function')window.echoTtsRange(" + JSONObject.quote(token) + "," + offset + "," + offset + ");");
            }
        } catch (Exception ignored) { }
    }
    private void announcePlayback() {
        PlaybackService service = playback;
        if (service == null || !service.isReady()) return;
        postJs("if(typeof window.echoNativeVoicesReady==='function')window.echoNativeVoicesReady();");
        onPlaybackState(snapshotState(service.snapshotJson()));
    }
    private String snapshotState(String json) {
        try { return new JSONObject(json).put("reason", "snapshot").put("source", "snapshot").toString(); }
        catch (Exception ignored) { return "{}"; }
    }
    private void postJs(final String script) {
        if (destroyed || reader == null) return;
        reader.post(() -> { if (!destroyed && visible && reader != null) reader.evaluateJavascript(script, null); });
    }
    // Store purchase results must reach the page even when the app comes back from the Play sheet.
    private void postBillingJs(final String script) {
        if (destroyed || reader == null) return;
        reader.post(() -> { if (!destroyed && reader != null) reader.evaluateJavascript(script, null); });
    }
    public final class Bridge {
        @JavascriptInterface public boolean ttsAvailable() { PlaybackService service = playback; return service != null && service.isReady(); }
        @JavascriptInterface public String ttsVoices() { PlaybackService service = playback; return service == null ? "[]" : service.voicesJson(); }
        @JavascriptInterface public String ttsVoicesJSON() { return ttsVoices(); }
        @JavascriptInterface public boolean ttsBookAvailable() { return ttsAvailable(); }
        @JavascriptInterface public String ttsBookSnapshot() { PlaybackService service = playback; return service == null ? "{}" : snapshotState(service.snapshotJson()); }
        @JavascriptInterface public String ttsListeningClock() { PlaybackService service = playback; return service == null ? "{}" : service.listeningClockJson(); }
        @JavascriptInterface public void ttsPlayBook(final String json) {
            runOnUiThread(() -> {
                PlaybackService service = playback;
                if (destroyed || service == null || !service.isReady()) return;
                try {
                    startForegroundService(new Intent(MainActivity.this, PlaybackService.class).setAction(PlaybackService.ACTIVATE));
                    service.playBook(json);
                } catch (RuntimeException error) {
                    service.stopBook();
                    Toast.makeText(MainActivity.this, "Playback could not start. Open EchoReader and try again.", Toast.LENGTH_LONG).show();
                }
            });
        }
        @JavascriptInterface public void ttsPauseBook() { runOnUiThread(() -> { if (playback != null) playback.pauseBook(); }); }
        @JavascriptInterface public void ttsResumeBook() { runOnUiThread(() -> { if (playback != null) playback.resumeBook(); }); }
        @JavascriptInterface public void ttsSeekBook(final double seconds) { runOnUiThread(() -> { if (playback != null) playback.seekBook(seconds); }); }
        @JavascriptInterface public void ttsStopBook() { runOnUiThread(() -> { if (playback != null) playback.stopBook(); }); }
        @JavascriptInterface public void ttsSetVoice(final String uri) { runOnUiThread(() -> { if (playback != null) playback.setVoice(uri); }); }
        @JavascriptInterface public void ttsStop() { ttsStopBook(); }
        @JavascriptInterface public void ttsSpeak(final String text, final String rate, final String token) {
            try {
                JSONObject request = new JSONObject().put("bookId", "legacy:" + token).put("title", "EchoReader narration")
                    .put("text", text).put("rate", Double.parseDouble(rate)).put("offset", 0).put("token", token);
                ttsPlayBook(request.toString());
            } catch (Exception ignored) { }
        }
    }
    @Override protected void onResume() { super.onResume(); visible = true; announcePlayback(); }
    @Override protected void onPause() { visible = false; super.onPause(); }
    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != PICK_FILE || fileCallback == null) return;
        List<Uri> chosen = new ArrayList<>();
        if (resultCode == RESULT_OK && data != null) {
            ClipData clip = data.getClipData();
            if (clip != null) for (int i = 0; i < clip.getItemCount(); i++) chosen.add(clip.getItemAt(i).getUri());
            else if (data.getData() != null) chosen.add(data.getData());
        }
        fileCallback.onReceiveValue(chosen.isEmpty() ? null : chosen.toArray(new Uri[0]));
        fileCallback = null;
    }
    @Override public void onBackPressed() {
        if (reader == null) { super.onBackPressed(); return; }
        String script = "(function(){var key=function(){document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));};if(document.querySelector('.library-book-menu')){key();return true;}var dialogs=document.querySelectorAll('dialog[open]');if(dialogs.length){var d=dialogs[dialogs.length-1];if(d.dispatchEvent(new Event('cancel',{cancelable:true})))d.close();return true;}if(document.querySelector('.reader-tour-bubble:not([hidden]),.echo-ai-panel:not([hidden])')){key();return true;}return false;})()";
        reader.evaluateJavascript(script, value -> {
            if (destroyed || "true".equals(value)) return;
            if (reader.canGoBack()) reader.goBack(); else MainActivity.super.onBackPressed();
        });
    }
    @Override protected void onDestroy() {
        destroyed = true;
        if (playback != null) playback.detach(this);
        if (bound) { unbindService(connection); bound = false; }
        playback = null;
        if (fileCallback != null) { fileCallback.onReceiveValue(null); fileCallback = null; }
        if (billing != null) { billing.shutdown(); reader.removeJavascriptInterface("EchoBilling"); billing = null; }
        if (reader != null) { reader.removeJavascriptInterface("EchoApp"); reader.stopLoading(); reader.destroy(); reader = null; }
        super.onDestroy();
    }
}
