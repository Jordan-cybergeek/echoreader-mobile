package za.co.echoreader.test;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Binder;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.util.Base64;
import org.json.JSONArray;
import org.json.JSONObject;
import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/** Owns speech and its complete queue independently of the WebView/Activity. */
public final class PlaybackService extends Service {
    public static final String ACTIVATE = "za.co.echoreader.test.ACTIVATE";
    private static final String PLAY = "za.co.echoreader.test.PLAY";
    private static final String PAUSE = "za.co.echoreader.test.PAUSE";
    private static final String REWIND = "za.co.echoreader.test.REWIND";
    private static final String FORWARD = "za.co.echoreader.test.FORWARD";
    private static final String STOP = "za.co.echoreader.test.STOP";
    private static final String CHANNEL = "echo_reader_playback_v1";
    private static final int NOTIFICATION_ID = 40;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final IBinder binder = new LocalBinder();
    private WeakReference<Listener> listener = new WeakReference<>(null);
    private TextToSpeech speech;
    private Voice defaultVoice;
    private final Map<String, Voice> voices = new HashMap<>();
    private volatile boolean ready;
    private volatile String voiceJson = "[]";
    private volatile String snapshot = "{}";
    private MediaSession session;
    private NotificationManager notifications;
    private AudioManager audio;
    private AudioFocusRequest focusRequest;
    private PowerManager.WakeLock wakeLock;
    private boolean focusHeld, foreground, playing, resumeAfterFocus, noisyRegistered, destroyed;
    private String bookId = "", title = "EchoReader", author = "", text = "", token = "", status = "stopped";
    private String utteranceId = "";
    private long utteranceSequence, chunkStartedAt, lastWakeRenew;
    private int offset, chunkStart, chunkEnd;
    private boolean chunkStarted, chunkHasRanges;
    private double duration;
    private float rate = 1f;
    private Bitmap artwork;
    private final Object clockGuard = new Object();
    private SharedPreferences clockPreferences;
    private String sessionId;
    private long listenedMs, listeningStartedAt;

    public interface Listener { void onVoicesReady(); void onPlaybackState(String json); }
    public final class LocalBinder extends Binder { public PlaybackService service() { return PlaybackService.this; } }
    @Override public IBinder onBind(Intent intent) { return binder; }
    public boolean isReady() { return ready && !destroyed; }
    public String voicesJson() { return voiceJson; }
    public String snapshotJson() { return snapshot; }
    public String listeningClockJson() {
        try { return new JSONObject().put("sessionId", sessionId).put("listenedMs", totalListenedMs()).toString(); }
        catch (Exception ignored) { return "{}"; }
    }
    public void attach(Listener next) {
        listener = new WeakReference<>(next);
        if (ready && next != null) next.onVoicesReady();
        if (next != null && !bookId.isEmpty()) next.onPlaybackState(snapshot);
    }
    public void detach(Listener previous) { if (listener.get() == previous) listener.clear(); }

    @Override public void onCreate() {
        super.onCreate();
        clockPreferences = getSharedPreferences("echo_reader_listening_clock_v1", MODE_PRIVATE);
        sessionId = clockPreferences.getString("sessionId", null);
        if (sessionId == null || sessionId.isEmpty()) sessionId = UUID.randomUUID().toString();
        listenedMs = Math.max(0, clockPreferences.getLong("listenedMs", 0));
        clockPreferences.edit().putString("sessionId", sessionId).putLong("listenedMs", listenedMs).apply();
        notifications = (NotificationManager)getSystemService(NOTIFICATION_SERVICE);
        NotificationChannel channel = new NotificationChannel(CHANNEL, "Audiobook playback", NotificationManager.IMPORTANCE_LOW);
        channel.setDescription("EchoReader reading and listening controls");
        channel.setSound(null, null);
        channel.enableVibration(false);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        notifications.createNotificationChannel(channel);
        audio = (AudioManager)getSystemService(AUDIO_SERVICE);
        AudioAttributes attributes = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
        focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(attributes).setWillPauseWhenDucked(true)
            .setOnAudioFocusChangeListener(change -> {
                if (change == AudioManager.AUDIOFOCUS_GAIN) {
                    focusHeld = true;
                    if (resumeAfterFocus) { resumeAfterFocus = false; resumeBook(); }
                } else if (change == AudioManager.AUDIOFOCUS_LOSS) {
                    resumeAfterFocus = false; focusHeld = false; pauseInternal("focus", true);
                } else if (change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) {
                    resumeAfterFocus = playing; focusHeld = false; pauseInternal("focus", false);
                }
            }, main).build();
        wakeLock = ((PowerManager)getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "EchoReader:bookPlayback");
        wakeLock.setReferenceCounted(false);
        session = new MediaSession(this, "EchoReaderPlayback");
        session.setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS);
        session.setSessionActivity(openReader());
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { resumeBook(); }
            @Override public void onPause() { pauseBook(); }
            @Override public void onStop() { stopBook(); }
            @Override public void onSeekTo(long position) { seekBook(position / 1000d); }
            @Override public void onRewind() { skip(-10); }
            @Override public void onFastForward() { skip(10); }
            @Override public void onCustomAction(String action, Bundle extras) {
                if (REWIND.equals(action)) skip(-10); else if (FORWARD.equals(action)) skip(10);
            }
        }, main);
        artwork = BitmapFactory.decodeResource(getResources(), R.drawable.echo_reader_logo);
        speech = new TextToSpeech(getApplicationContext(), result -> main.post(() -> {
            if (destroyed || speech == null || result != TextToSpeech.SUCCESS) return;
            speech.setAudioAttributes(attributes);
            defaultVoice = speech.getDefaultVoice();
            cacheVoices(); ready = true;
            Listener current = listener.get(); if (current != null) current.onVoicesReady();
        }));
        speech.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override public void onStart(String id) { main.post(() -> {
                if (!currentUtterance(id)) return;
                chunkStarted = true; chunkStartedAt = SystemClock.elapsedRealtime();
                synchronized (clockGuard) { listeningStartedAt = chunkStartedAt; }
                publish("boundary", true);
            }); }
            @Override public void onDone(String id) { main.post(() -> {
                if (!currentUtterance(id)) return;
                finishListeningInterval(); offset = chunkEnd; utteranceId = "";
                if (offset >= text.length()) completeBook(); else speakNextChunk();
            }); }
            @Override public void onError(String id) { failedUtterance(id); }
            @Override public void onError(String id, int errorCode) { failedUtterance(id); }
            @Override public void onRangeStart(String id, int start, int end, int frame) { main.post(() -> {
                if (!currentUtterance(id)) return;
                chunkHasRanges = true;
                offset = Math.max(chunkStart, Math.min(chunkEnd, chunkStart + start));
                publish("boundary", false);
            }); }
        });
        main.post(tick);
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? "" : intent.getAction();
        // PendingIntent.getForegroundService requires prompt foreground acknowledgement,
        // including when a paused process is being restarted by a media button.
        if (!STOP.equals(action)) enterForeground();
        if (PLAY.equals(action)) resumeBook();
        else if (PAUSE.equals(action)) pauseBook();
        else if (REWIND.equals(action)) skip(-10);
        else if (FORWARD.equals(action)) skip(10);
        else if (STOP.equals(action)) stopBook();
        if (!playing) leaveForeground(false);
        if (text.isEmpty()) { notifications.cancel(NOTIFICATION_ID); stopSelf(); }
        return START_NOT_STICKY;
    }

    public void playBook(String json) {
        try {
            JSONObject request = new JSONObject(json);
            String nextText = request.optString("text", "");
            String nextId = request.optString("bookId", "");
            String nextToken = request.optString("token", "");
            if (nextText.trim().isEmpty() || nextId.isEmpty() || nextToken.isEmpty() || nextToken.length() > 128) throw new IllegalArgumentException();
            haltUtterance();
            bookId = nextId; token = nextToken; title = request.optString("title", "EchoReader");
            author = request.optString("author", ""); text = nextText;
            rate = (float)finite(request.optDouble("rate", 1), .5, 2);
            duration = request.optDouble("duration", 0);
            if (!Double.isFinite(duration) || duration <= 0) duration = Math.max(1, text.trim().split("\\s+").length / (2.5 * rate));
            offset = Math.max(0, Math.min(text.length(), request.optInt("offset", 0)));
            setVoice(request.optString("voiceURI", ""));
            artwork = bookArtwork(request.optString("cover", ""));
            updateMetadata();
            if (!ready || !acquireFocus()) { status = "error"; playing = false; publish("error", true); leaveForeground(true); releaseResources(); return; }
            playing = true; status = "playing"; session.setActive(true); enterForeground(); registerNoisy();
            publish("start", true); speakNextChunk();
        } catch (Exception error) {
            playing = false; status = "error"; haltUtterance(); publish("error", true); leaveForeground(true); releaseResources();
        }
    }
    public void pauseBook() { resumeAfterFocus = false; pauseInternal("pause", true); }
    private void pauseInternal(String reason, boolean abandon) {
        if (text.isEmpty()) return;
        offset = currentOffset(); playing = false; status = "paused"; haltUtterance();
        if (abandon) abandonFocus();
        releaseWake(); unregisterNoisy(); publish(reason, true);
        // Keep the foreground service during a temporary interruption so a
        // phone call ending can safely resume an already running session.
        if (abandon) leaveForeground(false);
    }
    public void resumeBook() {
        if (text.isEmpty() || !ready) return;
        if (playing) { publish("resume", true); return; }
        if (!acquireFocus()) { status = "paused"; publish("focus", true); return; }
        if (offset >= text.length()) offset = 0;
        resumeAfterFocus = false; playing = true; status = "playing";
        session.setActive(true); enterForeground(); registerNoisy(); publish("resume", true); speakNextChunk();
    }
    public void seekBook(double seconds) {
        if (text.isEmpty() || !Double.isFinite(seconds)) return;
        offset = (int)Math.floor(finite(seconds, 0, duration) / Math.max(.001, duration) * text.length());
        if (offset > 0 && offset < text.length() && Character.isLowSurrogate(text.charAt(offset)) && Character.isHighSurrogate(text.charAt(offset - 1))) offset--;
        haltUtterance(); publish("seek", true);
        if (playing) speakNextChunk();
    }
    public void stopBook() {
        resumeAfterFocus = false; offset = currentOffset(); playing = false; status = "stopped"; haltUtterance();
        releaseResources(); publish("stop", false); session.setActive(false); leaveForeground(true); stopSelf();
    }
    private void skip(int seconds) { seekBook(positionSeconds() + seconds); }
    private void completeBook() {
        offset = text.length(); playing = false; status = "ended"; haltUtterance();
        releaseResources(); publish("ended", false); session.setActive(false); leaveForeground(true); stopSelf();
    }
    private void speakNextChunk() {
        if (!playing || !ready) return;
        if (offset >= text.length()) { completeBook(); return; }
        int end = Math.min(text.length(), offset + 240);
        if (end < text.length()) {
            int space = text.lastIndexOf(' ', end);
            int newline = text.lastIndexOf('\n', end);
            int cut = Math.max(space, newline);
            if (cut > offset + 80) end = cut + 1;
            if (end < text.length() && Character.isLowSurrogate(text.charAt(end)) && Character.isHighSurrogate(text.charAt(end - 1))) end--;
        }
        chunkStart = offset; chunkEnd = end; chunkStarted = false; chunkHasRanges = false;
        utteranceId = "echo:" + (++utteranceSequence);
        String chunk = text.substring(chunkStart, chunkEnd);
        if (chunk.trim().isEmpty()) { offset = chunkEnd; speakNextChunk(); return; }
        speech.setSpeechRate(rate);
        if (speech.speak(chunk, TextToSpeech.QUEUE_FLUSH, new Bundle(), utteranceId) == TextToSpeech.ERROR) failedUtterance(utteranceId);
    }
    private boolean currentUtterance(String id) { return !destroyed && playing && id != null && id.equals(utteranceId); }
    private void failedUtterance(String id) { main.post(() -> {
        if (!currentUtterance(id)) return;
        offset = currentOffset(); playing = false; status = "error"; haltUtterance(); releaseResources(); publish("error", true); leaveForeground(false);
    }); }
    private void finishListeningInterval() {
        synchronized (clockGuard) {
            if (listeningStartedAt > 0) listenedMs += Math.max(0, SystemClock.elapsedRealtime() - listeningStartedAt);
            listeningStartedAt = 0;
            if (clockPreferences != null) clockPreferences.edit().putString("sessionId", sessionId).putLong("listenedMs", listenedMs).apply();
        }
    }
    private long totalListenedMs() {
        synchronized (clockGuard) {
            return listenedMs + (listeningStartedAt > 0 ? Math.max(0, SystemClock.elapsedRealtime() - listeningStartedAt) : 0);
        }
    }
    private void haltUtterance() { finishListeningInterval(); utteranceId = ""; chunkStarted = false; if (speech != null) speech.stop(); }
    private int currentOffset() {
        if (!playing || !chunkStarted || chunkHasRanges) return offset;
        String chunk = text.substring(chunkStart, chunkEnd);
        double expected = Math.max(.25, chunk.trim().split("\\s+").length / (2.5 * rate));
        double portion = Math.min(.98, Math.max(0, (SystemClock.elapsedRealtime() - chunkStartedAt) / 1000d / expected));
        return Math.max(offset, Math.min(chunkEnd, chunkStart + (int)(portion * (chunkEnd - chunkStart))));
    }
    private double positionSeconds() { return text.isEmpty() ? 0 : currentOffset() / (double)text.length() * duration; }
    private static double finite(double value, double min, double max) { return Double.isFinite(value) ? Math.max(min, Math.min(max, value)) : min; }

    public void setVoice(String uri) {
        Voice selected = voices.get(uri);
        if (speech != null) {
            if (selected != null) speech.setVoice(selected);
            else if (defaultVoice != null) speech.setVoice(defaultVoice);
        }
    }
    private void cacheVoices() {
        JSONArray result = new JSONArray(); voices.clear();
        Set<Voice> available = speech.getVoices();
        if (available != null) {
            List<Voice> sorted = new ArrayList<>(available);
            sorted.sort(Comparator.comparing(v -> v.getLocale().toLanguageTag() + v.getName()));
            for (Voice voice : sorted) {
                String uri = "android:" + voice.getName(); voices.put(uri, voice);
                try { result.put(new JSONObject().put("voiceURI", uri).put("name", voice.getName()).put("lang", voice.getLocale().toLanguageTag())
                    .put("localService", !voice.isNetworkConnectionRequired()).put("default", defaultVoice != null && defaultVoice.getName().equals(voice.getName()))); }
                catch (Exception ignored) { }
            }
        }
        voiceJson = result.toString();
    }
    private Bitmap bookArtwork(String cover) {
        if (cover.length() <= 2_000_000 && cover.startsWith("data:image/") && cover.indexOf(";base64,") > 0) {
            try {
                byte[] bytes = Base64.decode(cover.substring(cover.indexOf(',') + 1), Base64.DEFAULT);
                BitmapFactory.Options bounds = new BitmapFactory.Options(); bounds.inJustDecodeBounds = true;
                BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
                if (bounds.outWidth > 0 && bounds.outHeight > 0 && bounds.outWidth <= 12000 && bounds.outHeight <= 12000) {
                    BitmapFactory.Options options = new BitmapFactory.Options(); options.inSampleSize = Math.max(1, Math.max(bounds.outWidth, bounds.outHeight) / 512);
                    Bitmap image = BitmapFactory.decodeByteArray(bytes, 0, bytes.length, options);
                    if (image != null) return image;
                }
            } catch (RuntimeException ignored) { }
        }
        return BitmapFactory.decodeResource(getResources(), R.drawable.echo_reader_logo);
    }
    private void updateMetadata() {
        MediaMetadata.Builder data = new MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_MEDIA_ID, bookId)
            .putString(MediaMetadata.METADATA_KEY_TITLE, title).putString(MediaMetadata.METADATA_KEY_DISPLAY_TITLE, title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, author.isEmpty() ? "EchoReader" : author)
            .putString(MediaMetadata.METADATA_KEY_ALBUM, "EchoReader audiobook")
            .putLong(MediaMetadata.METADATA_KEY_DURATION, Math.max(1, (long)(duration * 1000)));
        if (artwork != null) data.putBitmap(MediaMetadata.METADATA_KEY_ART, artwork).putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, artwork).putBitmap(MediaMetadata.METADATA_KEY_DISPLAY_ICON, artwork);
        session.setMetadata(data.build());
    }
    private void publish(String reason, boolean notification) {
        int at = currentOffset();
        try {
            snapshot = new JSONObject().put("bookId", bookId).put("token", token).put("state", status).put("offset", at)
                .put("position", text.isEmpty() ? 0 : at / (double)text.length() * duration).put("duration", duration).put("rate", rate)
                .put("reason", reason).put("source", reason).put("sessionId", sessionId)
                .put("listenedMs", totalListenedMs()).toString();
        } catch (Exception ignored) { }
        long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_STOP |
            PlaybackState.ACTION_SEEK_TO | PlaybackState.ACTION_REWIND | PlaybackState.ACTION_FAST_FORWARD;
        int playbackState = playing ? PlaybackState.STATE_PLAYING : "ended".equals(status) || "stopped".equals(status) ? PlaybackState.STATE_STOPPED : PlaybackState.STATE_PAUSED;
        PlaybackState.Builder state = new PlaybackState.Builder().setActions(actions)
            .setState(playbackState, (long)(positionSeconds() * 1000), playing ? 1f : 0f, SystemClock.elapsedRealtime())
            .addCustomAction(new PlaybackState.CustomAction.Builder(REWIND, "Back 10 seconds", R.drawable.ic_rewind).build())
            .addCustomAction(new PlaybackState.CustomAction.Builder(FORWARD, "Forward 10 seconds", R.drawable.ic_forward).build());
        if ("error".equals(status)) state.setErrorMessage("This phone voice could not read the book. Choose another voice.");
        session.setPlaybackState(state.build());
        Listener current = listener.get(); if (current != null) current.onPlaybackState(snapshot);
        if (notification && !text.isEmpty()) notifications.notify(NOTIFICATION_ID, buildNotification());
    }
    private PendingIntent openReader() {
        Intent intent = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(this, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
    private PendingIntent action(String action, int request) {
        Intent intent = new Intent(this, PlaybackService.class).setAction(action);
        return PendingIntent.getForegroundService(this, request, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
    private Notification buildNotification() {
        Notification.Builder builder = new Notification.Builder(this, CHANNEL).setSmallIcon(R.drawable.ic_reader)
            .setContentTitle(title).setContentText(author.isEmpty() ? "EchoReader narration" : author)
            .setSubText(playing ? "Reading your book" : "Paused")
            .setContentIntent(openReader()).setVisibility(Notification.VISIBILITY_PUBLIC)
            .setCategory(Notification.CATEGORY_TRANSPORT).setOnlyAlertOnce(true)
            .setShowWhen(false).setOngoing(playing).setLargeIcon(artwork)
            .addAction(new Notification.Action.Builder(R.drawable.ic_rewind, "Back 10 seconds", action(REWIND, 1)).build())
            .addAction(new Notification.Action.Builder(playing ? R.drawable.ic_pause : R.drawable.ic_play, playing ? "Pause" : "Play", action(playing ? PAUSE : PLAY, 2)).build())
            .addAction(new Notification.Action.Builder(R.drawable.ic_forward, "Forward 10 seconds", action(FORWARD, 3)).build())
            .addAction(new Notification.Action.Builder(R.drawable.ic_stop, "Stop", action(STOP, 4)).build())
            .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0, 1, 2));
        return builder.build();
    }
    private void enterForeground() {
        if (destroyed) return;
        Notification notification = buildNotification();
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        else startForeground(NOTIFICATION_ID, notification);
        foreground = true;
        if (playing) acquireWake();
    }
    private void leaveForeground(boolean remove) {
        if (foreground) { stopForeground(remove ? STOP_FOREGROUND_REMOVE : STOP_FOREGROUND_DETACH); foreground = false; }
        if (remove) notifications.cancel(NOTIFICATION_ID);
    }
    private boolean acquireFocus() {
        if (focusHeld) return true;
        focusHeld = audio.requestAudioFocus(focusRequest) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
        return focusHeld;
    }
    private void abandonFocus() { resumeAfterFocus = false; audio.abandonAudioFocusRequest(focusRequest); focusHeld = false; }
    private void acquireWake() { wakeLock.acquire(10 * 60 * 1000L); lastWakeRenew = SystemClock.elapsedRealtime(); }
    private void releaseWake() { if (wakeLock != null && wakeLock.isHeld()) wakeLock.release(); }
    private final BroadcastReceiver noisy = new BroadcastReceiver() { @Override public void onReceive(Context context, Intent intent) { pauseBook(); } };
    private void registerNoisy() {
        if (noisyRegistered) return;
        IntentFilter filter = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(noisy, filter, Context.RECEIVER_NOT_EXPORTED);
        else registerReceiver(noisy, filter);
        noisyRegistered = true;
    }
    private void unregisterNoisy() { if (noisyRegistered) { unregisterReceiver(noisy); noisyRegistered = false; } }
    private void releaseResources() { abandonFocus(); releaseWake(); unregisterNoisy(); }
    private final Runnable tick = new Runnable() { @Override public void run() {
        if (destroyed) return;
        if (playing) {
            if (SystemClock.elapsedRealtime() - lastWakeRenew > 5 * 60 * 1000 || !wakeLock.isHeld()) acquireWake();
            publish("boundary", false);
        }
        main.postDelayed(this, 1000);
    } };
    @Override public void onDestroy() {
        finishListeningInterval();
        destroyed = true; ready = false; playing = false; listener.clear(); main.removeCallbacksAndMessages(null);
        releaseResources(); leaveForeground(true);
        if (speech != null) { speech.stop(); speech.shutdown(); speech = null; }
        if (session != null) { session.setActive(false); session.release(); }
        super.onDestroy();
    }
}
