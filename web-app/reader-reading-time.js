/* Count time spent with a story, rather than adding minutes when opening a book. */
(function () {
  'use strict';
  function minutesLabel(minutes) {
    var value = Number(minutes);
    var seconds = Math.floor((Number.isFinite(value) ? Math.max(0, value) : 0) * 60 + 0.000001);
    if (!seconds) return '0m';
    if (seconds < 60) return seconds + 's';
    var total = Math.floor(seconds / 60), hours = Math.floor(total / 60);
    return hours ? hours + 'h' + (total % 60 ? ' ' + total % 60 + 'm' : '') : total + 'm';
  }
  function nativeDelta(previous, incoming) {
    if (!incoming || typeof incoming.sessionId !== 'string' || !incoming.sessionId || !Number.isFinite(incoming.listenedMs) || incoming.listenedMs < 0) return null;
    var same = previous && previous.sessionId === incoming.sessionId;
    var before = same ? Math.max(0, Number(previous.listenedMs) || 0) : 0;
    var current = Math.max(before, incoming.listenedMs);
    return { milliseconds: current - before, clock: { sessionId: incoming.sessionId, listenedMs: current } };
  }
  window.formatReadingTime = minutesLabel;
  window.EchoReadingTime = Object.freeze({ format: minutesLabel, nativeDelta: nativeDelta });
  var lastTick = Date.now(), lastSave = lastTick, lastInteraction = lastTick;
  var dirty = false, readerWasOpen = false, nativePlaying = false;
  function appState() { return typeof state === 'object' && state ? state : null; }
  function updateMetric() {
    var value = appState();
    if (value) document.querySelectorAll('[data-reading-time]').forEach(function (node) { node.textContent = minutesLabel(value.minutes); });
  }
  function add(milliseconds) {
    var value = appState();
    if (!value || !Number.isFinite(milliseconds) || milliseconds <= 0) return;
    value.minutes = Math.max(0, Number(value.minutes) || 0) + milliseconds / 60000;
    dirty = true;
    updateMetric();
  }
  function persist(force) {
    if (!dirty || (!force && Date.now() - lastSave < 15000)) return;
    dirty = false; lastSave = Date.now();
    if (typeof save === 'function') save();
  }
  function syncListeningClock() {
    var value = appState();
    if (!value) return;
    try {
      if (!window.EchoApp || typeof window.EchoApp.ttsListeningClock !== 'function') return;
      var raw = window.EchoApp.ttsListeningClock();
      var result = nativeDelta(value.nativeReadingClock, typeof raw === 'string' ? JSON.parse(raw) : raw);
      if (!result) return;
      value.nativeReadingClock = result.clock;
      add(result.milliseconds);
    } catch (ignore) {}
  }
  function tick() {
    var now = Date.now(), elapsed = Math.max(0, Math.min(5000, now - lastTick));
    lastTick = now;
    if (!document.hidden) syncListeningClock();
    var open = !!document.querySelector('#reader-dialog[open]');
    if (open && !readerWasOpen) lastInteraction = now;
    readerWasOpen = open;
    var playing = typeof playbackActive !== 'undefined' && playbackActive && !(typeof playbackPaused !== 'undefined' && playbackPaused);
    var nativeBook = false;
    try { nativeBook = !!(window.EchoApp && typeof window.EchoApp.ttsBookAvailable === 'function' && window.EchoApp.ttsBookAvailable()); } catch (ignore) {}
    // Native playback supplies its elapsed listening clock, including screen-off time.
    // Visible manual reading and browser narration are counted here, once per interval.
    if (!document.hidden && !nativePlaying && !(nativeBook && playing) && (playing || (open && now - lastInteraction < 120000))) add(elapsed);
    updateMetric(); persist(false);
  }
  window.addEventListener('echo:native-book-state', function (event) {
    var value = appState(), incoming = event.detail;
    if (!value || !incoming) return;
    var result = nativeDelta(value.nativeReadingClock, incoming);
    if (result) {
      value.nativeReadingClock = result.clock;
      add(result.milliseconds);
    }
    nativePlaying = incoming.state === 'playing';
    lastTick = Date.now();
    persist(incoming.state !== 'playing');
  });
  ['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach(function (type) {
    document.addEventListener(type, function () { lastInteraction = Date.now(); }, { passive: true, capture: true });
  });
  document.addEventListener('visibilitychange', function () { tick(); persist(true); lastTick = Date.now(); });
  window.addEventListener('pagehide', function () { tick(); persist(true); });
  document.addEventListener('close', function () { tick(); persist(true); }, true);
  setInterval(tick, 1000);
})();
