/* Optional on-device Arabic narration using Piper TTS (ar_JO-kareem-medium, ONNX/WASM).
 * Only downloads the ~60 MB Arabic voice model after explicit user consent.
 * Reuses EchoReader's Cache Storage and existing voice picker. */
(function () {
  'use strict';

  var ARABIC_VOICES = {
    'piper:ar_JO-kareem-medium': {
      id: 'ar_JO-kareem-medium',
      name: 'Kareem',
      lang: 'Arabic',
      code: 'ar',
      traits: 'Clear · Natural · Modern Standard Arabic',
      uses: 'Arabic fiction, articles & everyday reading',
      intro: 'Clear, natural Modern Standard Arabic narration on this device (~60 MB model, downloaded once).',
      modelUrl: 'https://huggingface.co/rhasspy/piper-voices/resolve/main/ar/ar_JO/kareem/medium/ar_JO-kareem-medium.onnx',
      configUrl: 'https://huggingface.co/rhasspy/piper-voices/resolve/main/ar/ar_JO/kareem/medium/ar_JO-kareem-medium.onnx.json'
    }
  };

  var CACHE_NAME = 'echoreader-piper-arabic-v1';
  var approved = false;

  function selected(value) {
    var v = value != null ? String(value) : (typeof state === 'object' && state ? String(state.voice || '') : '');
    return ARABIC_VOICES[v] || null;
  }

  function allow(value) {
    var info = selected(value);
    if (!info || approved) return true;
    approved = typeof window.confirm === 'function'
      ? window.confirm('Download the on-device Arabic voice model (' + info.name + ', ~60 MB)? Your book text stays on this device. Use Wi-Fi if possible.')
      : true;
    return approved;
  }

  async function downloadModel(voiceId, onProgress) {
    var info = ARABIC_VOICES[voiceId];
    if (!info) throw new Error('Unknown Arabic voice: ' + voiceId);
    if (!window.caches || typeof window.caches.open !== 'function') {
      throw new Error('Offline storage is unavailable in this browser.');
    }
    var cache = await window.caches.open(CACHE_NAME);
    var cfgHit = await cache.match(info.configUrl);
    if (!cfgHit) {
      var cfgRes = await fetch(info.configUrl, { credentials: 'omit' });
      if (!cfgRes.ok) throw new Error('Could not download Arabic voice config.');
      await cache.put(info.configUrl, cfgRes.clone());
    }
    var modelHit = await cache.match(info.modelUrl);
    if (modelHit) return { cached: true, configUrl: info.configUrl, modelUrl: info.modelUrl };
    if (typeof onProgress === 'function') onProgress('Downloading Arabic voice model (~60 MB)…');
    var modelRes = await fetch(info.modelUrl, { credentials: 'omit' });
    if (!modelRes.ok) throw new Error('Could not download Arabic voice model.');
    await cache.put(info.modelUrl, modelRes.clone());
    return { cached: false, configUrl: info.configUrl, modelUrl: info.modelUrl };
  }

  // Register Arabic Piper voices into the existing voiceOptions() dropdown if present.
  if (typeof window.voiceOptions === 'function') {
    var origVoiceOptions = window.voiceOptions;
    window.voiceOptions = function () {
      var html = origVoiceOptions();
      var current = typeof state === 'object' && state ? String(state.voice || '') : '';
      var opts = Object.keys(ARABIC_VOICES).map(function (id) {
        var info = ARABIC_VOICES[id];
        return '<option value="' + id + '"' + (current === id ? ' selected' : '') + '>Piper · ' + info.name + ' (' + info.lang + ')</option>';
      }).join('');
      return (ARABIC_VOICES[current] ? html.replace(/ selected/g, '') : html) +
        '<optgroup label="Piper AI · Arabic (On device)">' + opts + '</optgroup>';
    };
  }

  window.echoPiperArabic = Object.freeze({
    voices: ARABIC_VOICES,
    cacheName: CACHE_NAME,
    selected: selected,
    allow: allow,
    approve: function () { approved = true; },
    downloadModel: downloadModel
  });
})();
