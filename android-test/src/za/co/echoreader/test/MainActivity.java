package za.co.echoreader.test;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ComponentName;
import android.content.ServiceConnection;
import android.os.IBinder;
import android.webkit.JsResult;
import android.webkit.JsPromptResult;
import android.widget.EditText;
import android.content.ClipData;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.webkit.JavascriptInterface;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/** Local-only phone testing shell. Remote pages never receive the native bridge. */
public final class MainActivity extends Activity implements PlaybackService.Listener {
    private static final String ASSET_HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + ASSET_HOST + "/assets/web-app/phone-test.html";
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
        reader.addJavascriptInterface(new Bridge(), "EchoApp");
        reader.setWebViewClient(new LocalClient());
        reader.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
                if (!localOrigin(Uri.parse(url))) { result.cancel(); return true; }
                new AlertDialog.Builder(MainActivity.this).setMessage(message).setPositiveButton("OK", (dialog, which) -> result.confirm())
                    .setOnCancelListener(dialog -> result.cancel()).show();
                return true;
            }
            @Override public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
                if (!localOrigin(Uri.parse(url))) { result.cancel(); return true; }
                new AlertDialog.Builder(MainActivity.this).setMessage(message).setPositiveButton("OK", (dialog, which) -> result.confirm())
                    .setNegativeButton("Cancel", (dialog, which) -> result.cancel()).setOnCancelListener(dialog -> result.cancel()).show();
                return true;
            }
            @Override public boolean onJsPrompt(WebView view, String url, String message, String value, JsPromptResult result) {
                if (!localOrigin(Uri.parse(url))) { result.cancel(); return true; }
                EditText input = new EditText(MainActivity.this); input.setText(value == null ? "" : value); input.setSingleLine(true);
                input.setSelectAllOnFocus(true);
                new AlertDialog.Builder(MainActivity.this).setMessage(message).setView(input)
                    .setPositiveButton("Save", (dialog, which) -> result.confirm(input.getText().toString()))
                    .setNegativeButton("Cancel", (dialog, which) -> result.cancel()).setOnCancelListener(dialog -> result.cancel()).show();
                return true;
            }
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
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
        setContentView(reader);
        bound = bindService(new Intent(this, PlaybackService.class), connection, BIND_AUTO_CREATE);
        reader.loadUrl(START_URL);
    }

    private boolean localOrigin(Uri uri) {
        return uri != null && "https".equalsIgnoreCase(uri.getScheme())
            && ASSET_HOST.equalsIgnoreCase(uri.getHost()) && (uri.getPort() == -1 || uri.getPort() == 443);
    }
    private static WebResourceResponse response(String mime, String text, int code, String reason) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        return new WebResourceResponse(mime, "UTF-8", code, reason, headers,
            new ByteArrayInputStream(text.getBytes(StandardCharsets.UTF_8)));
    }
    private WebResourceResponse resource(Uri uri, String method) {
        if (!"GET".equals(method)) return response("application/json", "{\"error\":\"Account services are not connected in this test build.\"}", 405, "Method Not Allowed");
        if (!localOrigin(uri)) {
            String host = uri == null ? "" : uri.getHost();
            if (uri != null && "https".equalsIgnoreCase(uri.getScheme())
                && ("fonts.googleapis.com".equalsIgnoreCase(host) || "fonts.gstatic.com".equalsIgnoreCase(host))) return null;
            return response("text/plain", "External resources are unavailable in the local test build.", 403, "Forbidden");
        }
        String path = uri.getPath();
        if (path == null || !path.startsWith("/assets/web-app/") || path.indexOf('\\') >= 0 || path.indexOf('\0') >= 0) return response("text/plain", "Not found", 404, "Not Found");
        String asset = path.substring("/assets/".length());
        for (String segment : asset.split("/")) if (segment.startsWith(".") || segment.isEmpty()) return response("text/plain", "Not found", 404, "Not Found");
        try {
            InputStream input = getAssets().open(asset);
            String mime = mimeType(asset);
            Map<String, String> headers = new HashMap<>();
            headers.put("Cache-Control", "no-store");
            headers.put("X-Content-Type-Options", "nosniff");
            if (mime.equals("text/html")) headers.put("Content-Security-Policy", "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob:; media-src 'self' data: blob:; connect-src 'self' data: blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'");
            return new WebResourceResponse(mime, mime.startsWith("text/") || mime.contains("javascript") || mime.contains("json") ? "UTF-8" : null, 200, "OK", headers, input);
        } catch (IOException error) { return response("text/plain", "Not found", 404, "Not Found"); }
    }
    private static String mimeType(String path) {
        String name = path.toLowerCase(Locale.ROOT);
        if (name.endsWith(".html")) return "text/html";
        if (name.endsWith(".js") || name.endsWith(".mjs")) return "text/javascript";
        if (name.endsWith(".css")) return "text/css";
        if (name.endsWith(".json") || name.endsWith(".map")) return "application/json";
        if (name.endsWith(".svg")) return "image/svg+xml";
        if (name.endsWith(".png")) return "image/png";
        if (name.endsWith(".jpg") || name.endsWith(".jpeg")) return "image/jpeg";
        if (name.endsWith(".webp")) return "image/webp";
        if (name.endsWith(".gif")) return "image/gif";
        if (name.endsWith(".mp3") || name.endsWith(".mpeg")) return "audio/mpeg";
        if (name.endsWith(".wav")) return "audio/wav";
        if (name.endsWith(".ogg")) return "audio/ogg";
        if (name.endsWith(".woff2")) return "font/woff2";
        if (name.endsWith(".woff")) return "font/woff";
        if (name.endsWith(".ttf")) return "font/ttf";
        if (name.endsWith(".otf")) return "font/otf";
        if (name.endsWith(".wasm")) return "application/wasm";
        if (name.endsWith(".pdf")) return "application/pdf";
        if (name.endsWith(".txt") || name.endsWith(".md")) return "text/plain";
        return "application/octet-stream";
    }
    private final class LocalClient extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) { return resource(request.getUrl(), request.getMethod()); }
        @Override public WebResourceResponse shouldInterceptRequest(WebView view, String url) { return resource(Uri.parse(url), "GET"); }
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) { return navigate(request.getUrl()); }
        @Override public boolean shouldOverrideUrlLoading(WebView view, String url) { return navigate(Uri.parse(url)); }
        @Override public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) { handler.cancel(); }
        @Override public void onPageFinished(WebView view, String url) { if (localOrigin(Uri.parse(url))) announcePlayback(); }
    }
    private boolean navigate(Uri uri) {
        if (localOrigin(uri)) return false;
        if (uri != null && "https".equalsIgnoreCase(uri.getScheme())) {
            try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); } catch (RuntimeException ignored) { }
        }
        return true;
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
        if (reader != null) { reader.removeJavascriptInterface("EchoApp"); reader.stopLoading(); reader.destroy(); reader = null; }
        super.onDestroy();
    }
}
