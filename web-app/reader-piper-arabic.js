/* Optional on-device narration using Piper TTS voices (ONNX/WASM).
 * Only downloads a voice model (~60 MB) after explicit user consent.
 * Uses EchoReader's Cache Storage, service worker shell and existing voice picker. */
(function () {
  'use strict';

  var PIPER_BASE = 'https://huggingface.co/rhasspy/piper-voices/resolve/main/';
  var VOICES = {
    'piper:ar_JO-kareem-medium': {
      id: 'ar_JO-kareem-medium',
      name: 'Kareem',
      lang: 'Arabic',
      code: 'ar',
      engine: 'espeak',
      espeak: 'ar',
      traits: 'Clear · Natural · Modern Standard Arabic',
      uses: 'Arabic fiction, articles & everyday reading',
      intro: 'Clear, natural Modern Standard Arabic narration on this device (~60 MB model, downloaded once).',
      introSample: 'voice-samples/piper-ar_JO-kareem-medium.wav?v=1',
      commonSample: 'voice-samples/piper-ar_JO-kareem-medium-common.wav?v=1',
      modelUrl: PIPER_BASE + 'ar/ar_JO/kareem/medium/ar_JO-kareem-medium.onnx',
      configUrl: PIPER_BASE + 'ar/ar_JO/kareem/medium/ar_JO-kareem-medium.onnx.json'
    },
    'piper:pt_PT-tugao-medium': {
      id: 'pt_PT-tugao-medium',
      name: 'Tugão',
      lang: 'Portuguese (Portugal)',
      code: 'pt',
      engine: 'espeak',
      espeak: 'pt',
      traits: 'Clear · Warm · European Portuguese',
      uses: 'Portuguese fiction, articles & everyday reading',
      intro: 'Clear, warm European Portuguese narration on this device (~60 MB model, downloaded once).',
      introSample: 'voice-samples/piper-pt_PT-tugao-medium.wav?v=1',
      commonSample: 'voice-samples/piper-pt_PT-tugao-medium-common.wav?v=1',
      modelUrl: PIPER_BASE + 'pt/pt_PT/tug%C3%A3o/medium/pt_PT-tug%C3%A3o-medium.onnx',
      configUrl: PIPER_BASE + 'pt/pt_PT/tug%C3%A3o/medium/pt_PT-tug%C3%A3o-medium.onnx.json'
    },
    'piper:ko_KR-kss-medium': {
      id: 'ko_KR-kss-medium',
      name: 'Kss',
      lang: 'Korean',
      code: 'ko',
      engine: 'espeak',
      espeak: 'ko',
      traits: 'Clear · Steady · Natural Korean',
      uses: 'Korean fiction, articles & everyday reading',
      intro: 'Clear, natural Korean narration on this device (~60 MB model, downloaded once).',
      introSample: 'voice-samples/piper-ko_KR-kss-medium.wav?v=1',
      commonSample: 'voice-samples/piper-ko_KR-kss-medium-common.wav?v=1',
      modelUrl: PIPER_BASE + 'ko/ko_KR/kss/medium/ko_KR-kss-medium.onnx',
      configUrl: PIPER_BASE + 'ko/ko_KR/kss/medium/ko_KR-kss-medium.onnx.json'
    },
    'piper:zh_CN-huayan-medium': {
      id: 'zh_CN-huayan-medium',
      name: 'Huayan',
      lang: 'Chinese (Mandarin)',
      code: 'zh',
      engine: 'pinyin',
      espeak: 'cmn',
      traits: 'Clear · Gentle · Mandarin Chinese',
      uses: 'Chinese fiction, articles & everyday reading',
      intro: 'Clear, gentle Mandarin Chinese narration on this device (~60 MB model, downloaded once).',
      introSample: 'voice-samples/piper-zh_CN-huayan-medium.wav?v=1',
      commonSample: 'voice-samples/piper-zh_CN-huayan-medium-common.wav?v=1',
      modelUrl: PIPER_BASE + 'zh/zh_CN/huayan/medium/zh_CN-huayan-medium.onnx',
      configUrl: PIPER_BASE + 'zh/zh_CN/huayan/medium/zh_CN-huayan-medium.onnx.json'
    },
    'piper:af_ZA-google-medium': {
      id: 'af_ZA-google-medium',
      name: 'Anel',
      lang: 'Afrikaans',
      code: 'af',
      engine: 'espeak',
      espeak: 'af',
      sizeMB: 75,
      traits: 'Clear · Natural · Afrikaans',
      uses: 'Afrikaans fiction, articles & everyday reading',
      intro: 'Clear, natural Afrikaans narration on this device (~75 MB model, downloaded once).',
      introSample: 'voice-samples/piper-af_ZA-google-medium.wav?v=1',
      commonSample: 'voice-samples/piper-af_ZA-google-medium-common.wav?v=1',
      modelUrl: PIPER_BASE + 'af/af_ZA/google/medium/af_ZA-google-medium.onnx',
      configUrl: PIPER_BASE + 'af/af_ZA/google/medium/af_ZA-google-medium.onnx.json'
    },
    'piper:ja_JP-kokoro-medium': {
      id: 'ja_JP-kokoro-medium',
      name: 'Sora',
      lang: 'Japanese',
      code: 'ja',
      engine: 'openjtalk',
      espeak: 'ja',
      sizeMB: 120,
      traits: 'Clear · Gentle · Natural Japanese',
      uses: 'Japanese fiction, articles & everyday reading',
      intro: 'Clear, gentle Japanese narration with pitch accent on this device (~120 MB voice and pronunciation files, downloaded once).',
      introSample: 'voice-samples/piper-ja_JP-kokoro-medium.wav?v=1',
      commonSample: 'voice-samples/piper-ja_JP-kokoro-medium-common.wav?v=1',
      modelUrl: PIPER_BASE + 'ja/ja_JP/kokoro/medium/ja_JP-kokoro-medium.onnx',
      configUrl: PIPER_BASE + 'ja/ja_JP/kokoro/medium/ja_JP-kokoro-medium.onnx.json'
    },
    'piper:en_US-lessac-medium': {
      id: 'en_US-lessac-medium',
      name: 'Lessac',
      lang: 'English (US)',
      code: 'en',
      engine: 'espeak',
      espeak: 'en',
      traits: 'Clear · Natural · American English',
      uses: 'English fiction, articles & everyday reading',
      intro: 'Clear, natural American English narration on this device (~60 MB model, downloaded once).',
      introSample: 'voice-samples/piper-en_US-lessac-medium.wav?v=1',
      commonSample: 'voice-samples/piper-en_US-lessac-medium-common.wav?v=1',
      modelUrl: PIPER_BASE + 'en/en_US/lessac/medium/en_US-lessac-medium.onnx',
      configUrl: PIPER_BASE + 'en/en_US/lessac/medium/en_US-lessac-medium.onnx.json'
    },
    'piper:en_US-amy-medium': {
      id: 'en_US-amy-medium',
      name: 'Amy',
      lang: 'English (US)',
      code: 'en',
      engine: 'espeak',
      espeak: 'en',
      traits: 'Clear · Warm · American English',
      uses: 'English fiction, articles & everyday reading',
      intro: 'Clear, warm American English narration on this device (~60 MB model, downloaded once).',
      introSample: 'voice-samples/piper-en_US-amy-medium.wav?v=1',
      commonSample: 'voice-samples/piper-en_US-amy-medium-common.wav?v=1',
      modelUrl: PIPER_BASE + 'en/en_US/amy/medium/en_US-amy-medium.onnx',
      configUrl: PIPER_BASE + 'en/en_US/amy/medium/en_US-amy-medium.onnx.json'
    },
    'piper:en_GB-alba-medium': {
      id: 'en_GB-alba-medium',
      name: 'Alba',
      lang: 'English (UK)',
      code: 'en',
      engine: 'espeak',
      espeak: 'en',
      traits: 'Clear · Bright · British English',
      uses: 'English fiction, articles & everyday reading',
      intro: 'Clear, bright British English narration on this device (~60 MB model, downloaded once).',
      introSample: 'voice-samples/piper-en_GB-alba-medium.wav?v=1',
      commonSample: 'voice-samples/piper-en_GB-alba-medium-common.wav?v=1',
      modelUrl: PIPER_BASE + 'en/en_GB/alba/medium/en_GB-alba-medium.onnx',
      configUrl: PIPER_BASE + 'en/en_GB/alba/medium/en_GB-alba-medium.onnx.json'
    },
    'piper:en_US-ryan-medium': {
      id: 'en_US-ryan-medium',
      name: 'Ryan',
      lang: 'English (US)',
      code: 'en',
      engine: 'espeak',
      espeak: 'en',
      traits: 'Deep · Steady · American English',
      uses: 'English fiction, articles & everyday reading',
      intro: 'Deep, steady American English narration on this device (~60 MB model, downloaded once).',
      introSample: 'voice-samples/piper-en_US-ryan-medium.wav?v=1',
      commonSample: 'voice-samples/piper-en_US-ryan-medium-common.wav?v=1',
      modelUrl: PIPER_BASE + 'en/en_US/ryan/medium/en_US-ryan-medium.onnx',
      configUrl: PIPER_BASE + 'en/en_US/ryan/medium/en_US-ryan-medium.onnx.json'
    },
    'piper:en_US-joe-medium': {
      id: 'en_US-joe-medium',
      name: 'Joe',
      lang: 'English (US)',
      code: 'en',
      engine: 'espeak',
      espeak: 'en',
      traits: 'Warm · Friendly · American English',
      uses: 'English fiction, articles & everyday reading',
      intro: 'Warm, friendly American English narration on this device (~60 MB model, downloaded once).',
      introSample: 'voice-samples/piper-en_US-joe-medium.wav?v=1',
      commonSample: 'voice-samples/piper-en_US-joe-medium-common.wav?v=1',
      modelUrl: PIPER_BASE + 'en/en_US/joe/medium/en_US-joe-medium.onnx',
      configUrl: PIPER_BASE + 'en/en_US/joe/medium/en_US-joe-medium.onnx.json'
    },
    'piper:en_US-arctic-medium': {
      id: 'en_US-arctic-medium',
      name: 'Arctic',
      lang: 'English (US)',
      code: 'en',
      engine: 'espeak',
      espeak: 'en',
      traits: 'Clear · Crisp · American English',
      uses: 'English fiction, articles & everyday reading',
      intro: 'Clear, crisp American English narration on this device (~60 MB model, downloaded once).',
      introSample: 'voice-samples/piper-en_US-arctic-medium.wav?v=1',
      commonSample: 'voice-samples/piper-en_US-arctic-medium-common.wav?v=1',
      modelUrl: PIPER_BASE + 'en/en_US/arctic/medium/en_US-arctic-medium.onnx',
      configUrl: PIPER_BASE + 'en/en_US/arctic/medium/en_US-arctic-medium.onnx.json'
    },
    'piper:en_GB-cori-medium': {
      id: 'en_GB-cori-medium',
      name: 'Cori',
      lang: 'English (UK)',
      code: 'en',
      engine: 'espeak',
      espeak: 'en',
      traits: 'Bright · Clear · British English',
      uses: 'English fiction, articles & everyday reading',
      intro: 'Bright, clear British English narration on this device (~60 MB model, downloaded once).',
      introSample: 'voice-samples/piper-en_GB-cori-medium.wav?v=1',
      commonSample: 'voice-samples/piper-en_GB-cori-medium-common.wav?v=1',
      modelUrl: PIPER_BASE + 'en/en_GB/cori/medium/en_GB-cori-medium.onnx',
      configUrl: PIPER_BASE + 'en/en_GB/cori/medium/en_GB-cori-medium.onnx.json'
    },
    'piper:en_GB-alan-medium': {
      id: 'en_GB-alan-medium',
      name: 'Alan',
      lang: 'English (UK)',
      code: 'en',
      engine: 'espeak',
      espeak: 'en',
      traits: 'Calm · Steady · British English',
      uses: 'English fiction, articles & everyday reading',
      intro: 'Calm, steady British English narration on this device (~60 MB model, downloaded once).',
      introSample: 'voice-samples/piper-en_GB-alan-medium.wav?v=1',
      commonSample: 'voice-samples/piper-en_GB-alan-medium-common.wav?v=1',
      modelUrl: PIPER_BASE + 'en/en_GB/alan/medium/en_GB-alan-medium.onnx',
      configUrl: PIPER_BASE + 'en/en_GB/alan/medium/en_GB-alan-medium.onnx.json'
    },
    'piper:en_US-ljspeech-medium': {
      id: 'en_US-ljspeech-medium',
      name: 'Ljspeech',
      lang: 'English (US)',
      code: 'en',
      engine: 'espeak',
      espeak: 'en',
      traits: 'Clear · Classic · American English',
      uses: 'English fiction, articles & everyday reading',
      intro: 'Clear, classic American English narration on this device (~60 MB model, downloaded once).',
      introSample: 'voice-samples/piper-en_US-ljspeech-medium.wav?v=1',
      commonSample: 'voice-samples/piper-en_US-ljspeech-medium-common.wav?v=1',
      modelUrl: PIPER_BASE + 'en/en_US/ljspeech/medium/en_US-ljspeech-medium.onnx',
      configUrl: PIPER_BASE + 'en/en_US/ljspeech/medium/en_US-ljspeech-medium.onnx.json'
    }
  };

  var CACHE_NAME = 'echoreader-piper-arabic-v1';
  var approved = {};

  function selected(value) {
    var v = value != null ? String(value) : (typeof state === 'object' && state ? String(state.voice || '') : '');
    return VOICES[v] || null;
  }

  function allow(value) {
    var id = value != null ? String(value) : (typeof state === 'object' && state ? String(state.voice || '') : '');
    var info = VOICES[id];
    if (!info || approved[id]) return true;
    var files = info.engine === 'openjtalk' ? 'voice and pronunciation files' : 'voice model';
    approved[id] = typeof window.confirm === 'function'
      ? window.confirm('Download the on-device ' + info.lang + ' ' + files + ' (' + info.name + ', ~' + (info.sizeMB || 60) + ' MB)? Your book text stays on this device. Use Wi-Fi if possible.')
      : true;
    return approved[id];
  }

  async function downloadModel(voiceId, onProgress) {
    var info = VOICES[String(voiceId || '')];
    if (!info) throw new Error('Unknown Piper voice: ' + voiceId);
    if (!window.caches || typeof window.caches.open !== 'function') {
      throw new Error('Offline storage is unavailable in this browser.');
    }
    var cache = await window.caches.open(CACHE_NAME);
    var cfgHit = await cache.match(info.configUrl);
    if (!cfgHit) {
      var cfgRes = await fetch(info.configUrl, { credentials: 'omit' });
      if (!cfgRes.ok) throw new Error('Could not download voice config.');
      await cache.put(info.configUrl, cfgRes.clone());
    }
    var modelHit = await cache.match(info.modelUrl);
    if (modelHit) return { cached: true, configUrl: info.configUrl, modelUrl: info.modelUrl };
    if (typeof onProgress === 'function') onProgress('Downloading ' + info.name + ' voice model (~' + (info.sizeMB || 60) + ' MB)…');
    var modelRes = await fetch(info.modelUrl, { credentials: 'omit' });
    if (!modelRes.ok) throw new Error('Could not download voice model.');
    await cache.put(info.modelUrl, modelRes.clone());
    return { cached: false, configUrl: info.configUrl, modelUrl: info.modelUrl };
  }

  // Pure helpers shared by the worker engine and tests.
  function piperMergeVowelClusters(phones, clusters) {
    if (!clusters || !clusters.length) return phones;
    var keys = {}, max = 1;
    for (var c = 0; c < clusters.length; c++) {
      keys[clusters[c].join('\u0000')] = true;
      if (clusters[c].length > max) max = clusters[c].length;
    }
    var out = [], i = 0;
    while (i < phones.length) {
      var take = 0;
      for (var n = Math.min(max, phones.length - i); n > 1; n--) {
        if (keys[phones.slice(i, i + n).join('\u0000')]) { take = n; break; }
      }
      if (take) { out.push(phones.slice(i, i + take).join('')); i += take; }
      else { out.push(phones[i]); i++; }
    }
    return out;
  }

  function piperEspeakIds(line, idMap, clusters) {
    var chars = Array.from(String(line).normalize('NFD')).filter(function (c) {
      return c !== '\u200d' && c !== '\n' && c !== '\r';
    });
    var phones = piperMergeVowelClusters(chars, clusters || []);
    var pad = idMap._ ? idMap._[0] : 0, bos = idMap['^'] ? idMap['^'][0] : 1, eos = idMap.$ ? idMap.$[0] : 2;
    var ids = [bos, pad];
    for (var i = 0; i < phones.length; i++) {
      var list = idMap[phones[i]];
      if (!list) continue;
      for (var k = 0; k < list.length; k++) ids.push(list[k]);
      ids.push(pad);
    }
    ids.push(eos);
    return ids;
  }

  function piperPinyinSyllable(syl) {
    var m = /^([a-züv:]+?)([0-5])$/.exec(String(syl || ''));
    if (!m) return null;
    var base = m[1].replace(/u:/g, 'v').replace(/ü/g, 'v');
    var tone = m[2] === '0' ? '5' : m[2];
    var initials = ['zh', 'ch', 'sh', 'b', 'p', 'm', 'f', 'd', 't', 'n', 'l', 'g', 'k', 'h', 'j', 'q', 'x', 'r', 'z', 'c', 's', 'y', 'w'];
    var ini = '';
    for (var i = 0; i < initials.length; i++) {
      if (base.indexOf(initials[i]) === 0) { ini = initials[i]; break; }
    }
    var fin = ini ? base.slice(ini.length) : base;
    if (!fin) return null;
    return [ini || 'Ø', fin, tone];
  }

  function piperPinyinPhonemes(text, pinyinFn) {
    var src = String(text || '').replace(/[0-9]/g, function (d) { return '零一二三四五六七八九'[Number(d)]; });
    var parts = pinyinFn(src, { toneType: 'num', type: 'array' });
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var part = String(parts[i]);
      var syl = piperPinyinSyllable(part);
      if (syl) { out.push(syl[0], syl[1], syl[2]); continue; }
      for (var j = 0; j < part.length; j++) {
        var ch = part[j].toLowerCase();
        if (ch === ' ' || /[a-z]/.test(ch) || /[\u3000-\u303f\uff00-\uffef.,?!:;—…-]/.test(ch)) out.push(ch);
      }
    }
    return out;
  }

  function piperPinyinIds(phonemes, idMap) {
    var ends = {};
    ['1', '2', '3', '4', '5', '。', '？', '！', '.', '?', '!', '—', '…', '、', '，', '：', '；', ',', ':', ';', ' '].forEach(function (k) { ends[k] = true; });
    var pad = idMap._ ? idMap._[0] : 0, bos = idMap['^'] ? idMap['^'][0] : 1, eos = idMap.$ ? idMap.$[0] : 2;
    var ids = [bos];
    for (var i = 0; i < phonemes.length; i++) {
      var list = idMap[phonemes[i]];
      if (!list) continue;
      for (var k = 0; k < list.length; k++) ids.push(list[k]);
      if (ends[phonemes[i]]) ids.push(pad);
    }
    ids.push(eos);
    return ids;
  }

  // Convert piper-plus OpenJTalk tokens into Piper's IPA phoneme symbols.
  // Token layout: '^' '_' token '_' token ... ['$' or '?']; a pause is a '_' token.
  function piperJapanesePhones(tokens) {
    var PHONES = {
      a: 'a', i: 'i', u: 'ɯ', e: 'e', o: 'o',
      A: 'a', I: 'i', U: 'ɯ', E: 'e', O: 'o',
      k: 'k', ky: 'kʲ', kw: 'kʷ',
      g: 'ɡ', gy: 'ɡʲ', gw: 'ɡʷ',
      s: 's', sh: 'ɕ', z: 'z', j: 'dʑ', zy: 'dʑ',
      t: 't', ts: 'ts', ty: 'tʲ', ch: 'tɕ',
      d: 'd', dy: 'dʲ', n: 'n', ny: 'nʲ',
      h: 'h', hy: 'hʲ', f: 'ɸ',
      b: 'b', by: 'bʲ', p: 'p', py: 'pʲ',
      m: 'm', my: 'mʲ', y: 'j', r: 'ɾ', ry: 'ɾʲ', w: 'w', v: 'v',
      N: 'ɴ', cl: 'ʔ',
      N_m: 'ɴ', N_n: 'ɴ', N_ng: 'ɴ', N_uvular: 'ɴ',
      'a:': 'aa', 'i:': 'ii', 'u:': 'ɯɯ', 'e:': 'ee', 'o:': 'oo'
    };
    var PUA = {
      '\ue000': 'a:', '\ue001': 'i:', '\ue002': 'u:', '\ue003': 'e:', '\ue004': 'o:',
      '\ue005': 'cl', '\ue006': 'ky', '\ue007': 'kw', '\ue008': 'gy', '\ue009': 'gw',
      '\ue00a': 'ty', '\ue00b': 'dy', '\ue00c': 'py', '\ue00d': 'by', '\ue00e': 'ch', '\ue00f': 'ts',
      '\ue010': 'sh', '\ue011': 'zy', '\ue012': 'hy', '\ue013': 'ny', '\ue014': 'my', '\ue015': 'ry',
      '\ue016': '?', '\ue017': '?', '\ue018': '?',
      '\ue019': 'N_m', '\ue01a': 'N_n', '\ue01b': 'N_ng', '\ue01c': 'N_uvular'
    };
    var out = [], ended = false, i = 0;
    if (tokens[i] === '^') i++;
    if (tokens[i] === '_') i++;
    while (i < tokens.length) {
      var t = tokens[i++];
      if (t === '$') { if (!ended) out.push('.'); ended = true; break; }
      if (tokens[i] === '_') i++;
      if (t === '_') { out.push(','); continue; }
      if (t === '[') { if (out[out.length - 1] !== '↓') out.push('↑'); continue; }
      if (t === ']') { out.push('↓'); continue; }
      if (t === '#') { out.push('#'); continue; }
      if (t === '?') { out.push('?'); ended = true; continue; }
      if (t === '!' || t === '.') { out.push('.'); ended = true; continue; }
      var key = PUA[t] || t;
      if (key === '?' || key === '?!' || key === '?.' || key === '?~') { out.push('?'); ended = true; continue; }
      var ipa = PHONES[key];
      if (!ipa) continue;
      for (var c = 0; c < ipa.length; c++) out.push(ipa[c]);
    }
    if (out.length && !ended) out.push('.');
    return out;
  }

  function piperJapaneseSentences(text) {
    var src = String(text || '').trim();
    if (!src) return [];
    var out = [], start = 0, re = /[。．！？!?]+[」』）】〉》”’"')\]]*\s*/g, match;
    while ((match = re.exec(src))) {
      var end = match.index + match[0].length;
      var part = src.slice(start, end).trim();
      if (part) out.push(part);
      start = end;
    }
    var tail = src.slice(start).trim();
    if (tail) out.push(tail);
    return out;
  }

  // This factory runs inside the speech worker. Keep it self-contained.
  function echoPiperEngine(specs) {
    var TOOL_CACHE = 'echo-piper-tools-v1';
    var VOICE_CACHE = 'echoreader-piper-arabic-v1';
    var ESPEAK = 'https://cdn.jsdelivr.net/npm/espeak-ng@1.0.2/dist/';
    var ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/';
    var PINYIN = 'https://cdn.jsdelivr.net/npm/pinyin-pro@3.26.0/dist/index.mjs';
    var PIPER_PLUS = 'https://unpkg.com/piper-plus@0.9.1/dist/rust-wasm/';

    function blobUrl(data, type) { return URL.createObjectURL(new Blob([data], { type: type })); }

    async function asset(url, cacheName, onProgress) {
      var cache = await caches.open(cacheName);
      var hit = await cache.match(url);
      if (hit) return hit;
      var res = await fetch(url, { credentials: 'omit' });
      if (!res.ok) throw Error('Could not download ' + url.split('/').pop());
      if (!onProgress || !res.body || typeof res.body.getReader !== 'function') {
        await cache.put(url, res.clone());
        return res;
      }
      var total = Number(res.headers.get('content-length')) || 0;
      var reader = res.body.getReader(), chunks = [], loaded = 0;
      while (true) {
        var step = await reader.read();
        if (step.done) break;
        chunks.push(step.value);
        loaded += step.value.byteLength;
        onProgress(loaded, total);
      }
      var out = new Response(new Blob(chunks), { headers: { 'Content-Type': 'application/octet-stream' } });
      await cache.put(url, out.clone());
      return out;
    }

    var espeakReady, ortReady, pinyinReady, jaReady;
    function espeak() {
      return espeakReady ||= (async function () {
        var js = await asset(ESPEAK + 'espeak-ng.js', TOOL_CACHE);
        var wasm = await asset(ESPEAK + 'espeak-ng.wasm', TOOL_CACHE);
        var url = blobUrl(await js.arrayBuffer(), 'application/javascript');
        var mod;
        try { mod = await import(url); } finally { URL.revokeObjectURL(url); }
        return { create: mod.default || mod, wasmBinary: new Uint8Array(await wasm.arrayBuffer()) };
      })();
    }

    function ort() {
      return ortReady ||= (async function () {
        var js = await asset(ORT + 'ort.wasm.min.mjs', TOOL_CACHE);
        var mjs = await asset(ORT + 'ort-wasm-simd-threaded.mjs', TOOL_CACHE);
        var wasm = await asset(ORT + 'ort-wasm-simd-threaded.wasm', TOOL_CACHE);
        var url = blobUrl(await js.arrayBuffer(), 'application/javascript');
        var mod;
        try { mod = await import(url); } finally { URL.revokeObjectURL(url); }
        mod.env.wasm.wasmPaths = {
          mjs: blobUrl(await mjs.arrayBuffer(), 'application/javascript'),
          wasm: blobUrl(await wasm.arrayBuffer(), 'application/wasm')
        };
        mod.env.wasm.numThreads = 1;
        return mod;
      })();
    }

    function pinyinLib() {
      return pinyinReady ||= (async function () {
        var res = await asset(PINYIN, TOOL_CACHE);
        var url = blobUrl(await res.arrayBuffer(), 'application/javascript');
        try { return await import(url); } finally { URL.revokeObjectURL(url); }
      })();
    }

    function japanesePhonemizer(onProgress) {
      return jaReady ||= (async function () {
        var jsFile = await asset(PIPER_PLUS + 'piper_plus_wasm.js', TOOL_CACHE);
        var wasmFile = await asset(PIPER_PLUS + 'piper_plus_wasm_bg.wasm', TOOL_CACHE, onProgress);
        var url = blobUrl(await jsFile.arrayBuffer(), 'application/javascript');
        var mod;
        try { mod = await import(url); } finally { URL.revokeObjectURL(url); }
        await (mod.default || mod)({ module_or_path: new Uint8Array(await wasmFile.arrayBuffer()) });
        var tokens = [], map = {};
        function add(t) { if (!map[t]) { tokens.push(t); map[t] = [tokens.length]; } }
        for (var c = 0x20; c < 0x7f; c++) add(String.fromCharCode(c));
        for (var p = 0xe000; p <= 0xe0ff; p++) add(String.fromCharCode(p));
        'ɯɡʲʷɕʑɸɾɴʔ↑↓#、。！？「」『』（）'.split('').forEach(add);
        var config = { phoneme_type: 'openjtalk', language_id_map: { ja: 0 }, phoneme_id_map: map };
        return { phonemizer: new mod.WasmPhonemizer(JSON.stringify(config)), tokens: tokens };
      })();
    }

    async function espeakLines(text, voice) {
      var cli = await espeak();
      var engine = await cli.create({
        wasmBinary: cli.wasmBinary,
        locateFile: function () { return 'espeak-ng.wasm'; },
        arguments: ['-q', '--phonout=ipa', '--ipa=3', '-v', voice, '--', text]
      });
      var raw = engine.FS.readFile('ipa', { encoding: 'utf8' });
      var lines = [];
      raw.split(/\r?\n/).forEach(function (line) {
        line = line.replace(/\([^)]*\)/g, '').replace(/\u200d/g, '');
        if (line.trim()) lines.push(line);
      });
      return lines;
    }

    var loaded = {};
    function load(voice) {
      if (loaded[voice]) return loaded[voice];
      var spec = specs[voice];
      if (!spec) return Promise.reject(Error('Unknown Piper voice: ' + voice));
      var task = (async function () {
        var cfgRes = await asset(spec.configUrl, VOICE_CACHE);
        var config = await cfgRes.json();
        var runtime = await ort();
        var modelRes = await asset(spec.modelUrl, VOICE_CACHE, function (bytes, total) {
          if (typeof postMessage === 'function') postMessage({ loaded: bytes, progress: total ? Math.min(100, Math.floor(bytes / total * 100)) : -1 });
        });
        var jp = null;
        if (spec.engine === 'openjtalk') {
          jp = await japanesePhonemizer(function (bytes, total) {
            if (typeof postMessage === 'function') postMessage({ loaded: bytes, progress: total ? Math.min(100, Math.floor(bytes / total * 100)) : -1 });
          });
        }
        var bytes = new Uint8Array(await modelRes.arrayBuffer());
        var session = await runtime.InferenceSession.create(bytes, { executionProviders: ['wasm'] });
        var info = {
          spec: spec,
          config: config,
          session: session,
          ort: runtime,
          rate: (config.audio && config.audio.sample_rate) || 22050,
          idMap: config.phoneme_id_map || {}
        };
        if (jp) {
          info.phonemizer = jp.phonemizer;
          info.probeTokens = jp.tokens;
        }
        return info;
      })();
      loaded[voice] = task;
      task.catch(function () { delete loaded[voice]; });
      return task;
    }

    async function run(info, ids, noise, lengthScale, noiseW) {
      var ortLib = info.ort;
      var names = Array.isArray(info.session.inputNames) && info.session.inputNames.length
        ? info.session.inputNames
        : ['input', 'input_lengths', 'scales'];
      var feeds = {};
      feeds[names[0]] = new ortLib.Tensor('int64', BigInt64Array.from(ids, function (n) { return BigInt(n); }), [1, ids.length]);
      feeds[names[1]] = new ortLib.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]);
      feeds[names[2]] = new ortLib.Tensor('float32', Float32Array.from([noise, lengthScale, noiseW]), [3]);
      if (names[3]) {
        var speaker = Number(info.config.default_speaker_id) || 0;
        feeds[names[3]] = new ortLib.Tensor('int64', BigInt64Array.from([BigInt(speaker)]), [1]);
      }
      var result = await info.session.run(feeds);
      var key = (info.session.outputNames && info.session.outputNames[0]) || Object.keys(result)[0];
      var audio = result[key].data;
      return audio instanceof Float32Array ? audio : Float32Array.from(audio);
    }

    async function generate(data) {
      var voice = String(data.voice || '');
      if (voice.indexOf('piper:') !== 0) voice = 'piper:' + voice;
      var info = await load(voice);
      var config = info.config;
      var speed = Math.max(0.5, Math.min(2, Number(data.speed) || 1));
      var inference = config.inference || {};
      var noise = Number(inference.noise_scale) || 0.5;
      var lengthScale = (Number(inference.length_scale) || 1) / speed;
      var noiseW = Number(inference.noise_w) || 0.333;
      var text = String(data.text || '');
      var sentences = [];
      if (info.spec.engine === 'pinyin') {
        var lib = await pinyinLib();
        var phoneList = piperPinyinPhonemes(text, lib.pinyin);
        var pinyinIds = piperPinyinIds(phoneList, info.idMap);
        if (pinyinIds.length > 3) sentences.push(pinyinIds);
      } else if (info.spec.engine === 'openjtalk') {
        var jaParts = piperJapaneseSentences(text);
        for (var j = 0; j < jaParts.length; j++) {
          try {
            var result = info.phonemizer.phonemize(jaParts[j], 'ja');
            var rawIds = result.phonemeIds;
            var toks = [];
            for (var t = 0; t < rawIds.length; t++) toks.push(info.probeTokens[rawIds[t] - 1]);
            if (typeof result.free === 'function') result.free();
            var phones = piperJapanesePhones(toks);
            if (!phones.length) continue;
            var jaIds = piperEspeakIds(phones.join(''), info.idMap, []);
            if (jaIds.length > 3) sentences.push(jaIds);
          } catch (jaError) {}
        }
      } else {
        var lines = await espeakLines(text, info.spec.espeak || (config.espeak && config.espeak.voice) || 'en');
        for (var i = 0; i < lines.length; i++) {
          var ids = piperEspeakIds(lines[i], info.idMap, config.vowel_clusters || []);
          if (ids.length > 3) sentences.push(ids);
        }
      }
      if (!sentences.length) throw Error('No pronounceable text');
      var pieces = [], gapSize = Math.floor(info.rate * 0.12);
      for (var s = 0; s < sentences.length; s++) {
        var audio = await run(info, sentences[s], noise, lengthScale, noiseW);
        if (!audio || !audio.length) continue;
        var max = 0;
        for (var k = 0; k < audio.length; k++) { var abs = Math.abs(audio[k]); if (abs > max) max = abs; }
        if (max > 1e-8) for (var k2 = 0; k2 < audio.length; k2++) audio[k2] /= max;
        if (pieces.length && gapSize) pieces.push(new Float32Array(gapSize));
        pieces.push(audio);
      }
      var total = 0;
      for (var p = 0; p < pieces.length; p++) total += pieces[p].length;
      var out = new Float32Array(total), at = 0;
      for (var q = 0; q < pieces.length; q++) { out.set(pieces[q], at); at += pieces[q].length; }
      return { samples: out, rate: info.rate };
    }

    return {
      handles: function (voice) { return Boolean(specs[voice]); },
      load: load,
      generate: generate
    };
  }

  var engineSpecs = {};
  Object.keys(VOICES).forEach(function (id) {
    var info = VOICES[id];
    engineSpecs[id] = { modelUrl: info.modelUrl, configUrl: info.configUrl, engine: info.engine, espeak: info.espeak };
  });
  var engineSource = '(function(){' + [
    piperMergeVowelClusters, piperEspeakIds, piperPinyinSyllable, piperPinyinPhonemes, piperPinyinIds,
    piperJapanesePhones, piperJapaneseSentences, echoPiperEngine
  ].map(function (fn) { return fn.toString(); }).join('\n') + ';return echoPiperEngine;})()';

  // Register Piper voices into the existing voiceOptions() dropdown if present.
  if (typeof window.voiceOptions === 'function') {
    var origVoiceOptions = window.voiceOptions;
    window.voiceOptions = function () {
      var html = origVoiceOptions();
      var current = typeof state === 'object' && state ? String(state.voice || '') : '';
      var opts = Object.keys(VOICES).map(function (id) {
        var info = VOICES[id];
        return '<option value="' + id + '"' + (current === id ? ' selected' : '') + '>Piper · ' + info.name + ' (' + info.lang + ')</option>';
      }).join('');
      return (VOICES[current] ? html.replace(/ selected/g, '') : html) +
        '<optgroup label="Piper AI · Multilingual (On device)">' + opts + '</optgroup>';
    };
  }

  window.echoPiperArabic = Object.freeze({
    voices: VOICES,
    cacheName: CACHE_NAME,
    selected: selected,
    allow: allow,
    approve: function () { Object.keys(VOICES).forEach(function (id) { approved[id] = true; }); },
    downloadModel: downloadModel,
    engineSpecs: engineSpecs,
    engineSource: engineSource,
    helpers: {
      mergeVowelClusters: piperMergeVowelClusters,
      espeakIds: piperEspeakIds,
      pinyinSyllable: piperPinyinSyllable,
      pinyinPhonemes: piperPinyinPhonemes,
      pinyinIds: piperPinyinIds,
      japanesePhones: piperJapanesePhones,
      japaneseSentences: piperJapaneseSentences
    }
  });
})();
