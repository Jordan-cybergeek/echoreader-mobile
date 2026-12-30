/* Voice settings sheet for the reader. Pick a narrator and hear short prerecorded samples
 * without changing the selection. Previews never load the Kokoro model. */
(function () {
  'use strict';

  var dialog = null;
  var opener = null;
  var pending = null;
  var filterType = 'all';
  var languageFilter = 'auto';
  var detectedLang = { code: 'en', label: 'English' };
  var previewMode = 'intro';
  var previewingValue = '';
  var previewAudio = null;
  var previewAudioCtx = null;
  var previewBufferSource = null;
  var deviceSample = null;
  var previewToken = 0;
  var COMMON_SENTENCE = 'A quiet mind makes room for new ideas. This is EchoReader.';
  var KOKORO_SAMPLES = {
    'kokoro:af_heart': 'voice-samples/kokoro-af_heart.mp3?v=3',
    'kokoro:af_bella': 'voice-samples/kokoro-af_bella.mp3?v=3',
    'kokoro:af_nicole': 'voice-samples/kokoro-af_nicole.mp3?v=3',
    'kokoro:af_sarah': 'voice-samples/kokoro-af_sarah.mp3?v=3',
    'kokoro:af_sky': 'voice-samples/kokoro-af_sky.mp3?v=3',
    'kokoro:am_adam': 'voice-samples/kokoro-am_adam.mp3?v=3',
    'kokoro:am_echo': 'voice-samples/kokoro-am_echo.mp3?v=3',
    'kokoro:am_michael': 'voice-samples/kokoro-am_michael.mp3?v=3',
    'kokoro:bf_emma': 'voice-samples/kokoro-bf_emma.mp3?v=3',
    'kokoro:bf_alice': 'voice-samples/kokoro-bf_alice.mp3?v=3',
    'kokoro:bf_lily': 'voice-samples/kokoro-bf_lily.mp3?v=3',
    'kokoro:bm_daniel': 'voice-samples/kokoro-bm_daniel.mp3?v=3',
    'kokoro:bm_george': 'voice-samples/kokoro-bm_george.mp3?v=3',
    'kokoro:bm_lewis': 'voice-samples/kokoro-bm_lewis.mp3?v=3'
  };
  var KOKORO_COMMON_SAMPLES = {
    'kokoro:af_heart': 'voice-samples/kokoro-af_heart-common.wav?v=1',
    'kokoro:af_bella': 'voice-samples/kokoro-af_bella-common.wav?v=1',
    'kokoro:af_nicole': 'voice-samples/kokoro-af_nicole-common.wav?v=1',
    'kokoro:af_sarah': 'voice-samples/kokoro-af_sarah-common.wav?v=1',
    'kokoro:af_sky': 'voice-samples/kokoro-af_sky-common.wav?v=1',
    'kokoro:am_adam': 'voice-samples/kokoro-am_adam-common.wav?v=1',
    'kokoro:am_echo': 'voice-samples/kokoro-am_echo-common.wav?v=1',
    'kokoro:am_michael': 'voice-samples/kokoro-am_michael-common.wav?v=1',
    'kokoro:bf_emma': 'voice-samples/kokoro-bf_emma-common.wav?v=1',
    'kokoro:bf_alice': 'voice-samples/kokoro-bf_alice-common.wav?v=1',
    'kokoro:bf_lily': 'voice-samples/kokoro-bf_lily-common.wav?v=1',
    'kokoro:bm_daniel': 'voice-samples/kokoro-bm_daniel-common.wav?v=1',
    'kokoro:bm_george': 'voice-samples/kokoro-bm_george-common.wav?v=1',
    'kokoro:bm_lewis': 'voice-samples/kokoro-bm_lewis-common.wav?v=1'
  };
  var KOKORO_PROFILES = {
    af_heart: {
      traits: 'Warm · Natural · Friendly',
      uses: 'Fiction, memoirs & everyday reading',
      intro: 'Warm, natural and approachable. Well suited for general fiction, memoirs and everyday reading.'
    },
    af_bella: {
      traits: 'Soft · Calm · Relaxed',
      uses: 'Storytelling, novels & evening reading',
      intro: 'Calm, soft and relaxed. A comfortable choice for storytelling, novels and bedtime reading.'
    },
    af_nicole: {
      traits: 'Soft · Breathy · Gentle',
      uses: 'Quiet stories, reflection & relaxed listening',
      intro: 'Soft, gentle and unhurried. Best for reflective writing, quiet fiction and winding down.'
    },
    af_sarah: {
      traits: 'Clear · Friendly · Steady',
      uses: 'Articles, non-fiction & everyday fiction',
      intro: 'Clear, steady and friendly. Works well for general fiction, articles and longer reading sessions.'
    },
    af_sky: {
      traits: 'Light · Bright · Cheerful',
      uses: 'Light fiction, YA & uplifting stories',
      intro: 'Light, bright and easygoing. Good for upbeat storytelling, young adult and casual reading.'
    },
    am_adam: {
      traits: 'Deep · Confident · Steady',
      uses: 'Fiction, fantasy, history & adventure',
      intro: 'Deep, steady and confident. Well suited for fantasy, adventure, history and gripping narratives.'
    },
    am_echo: {
      traits: 'Smooth · Calm · Even',
      uses: 'Mystery, essays & long listening',
      intro: 'Smooth, calm and even-paced. Suits mystery, reflective essays and focused long-form listening.'
    },
    am_michael: {
      traits: 'Clear · Composed · Professional',
      uses: 'Academic, professional & educational',
      intro: 'Composed, crisp and professional. Ideal for academic material, business documents and educational books.'
    },
    bf_emma: {
      traits: 'Gentle · Warm · Refined',
      uses: 'Classics, romance & cosy reading',
      intro: 'Warm, gentle and refined with a British accent. Lovely for classics, romance and cosy evening reading.'
    },
    bf_alice: {
      traits: 'Crisp · Calm · Elegant',
      uses: 'Literary novels & classic fiction',
      intro: 'Crisp, calm and articulate with a British accent. Suits classic literature, drama and literary fiction.'
    },
    bf_lily: {
      traits: 'Light · Soft · Youthful',
      uses: 'Young adult & light fiction',
      intro: 'Light, soft and youthful with a British accent. Well suited for young adult and lighthearted stories.'
    },
    bm_daniel: {
      traits: 'Calm · Clear · Balanced',
      uses: 'News, articles & informative non-fiction',
      intro: 'Balanced, clear and calm with a British accent. Great for news, articles and informative non-fiction.'
    },
    bm_george: {
      traits: 'Deep · Formal · Authoritative',
      uses: 'History, drama & classic epic tales',
      intro: 'Deep, formal and commanding with a British accent. Best for history, classic drama and epic storytelling.'
    },
    bm_lewis: {
      traits: 'Warm · Mature · Confident',
      uses: 'Biographies, history & thoughtful non-fiction',
      intro: 'Warm, mature and confident with a British accent. Suits biographies, essays and thoughtful non-fiction.'
    }
  };

  var foreign = typeof echoLanguageEngine === 'function' ? echoLanguageEngine().voices : {};
  var FOREIGN_PROFILES = {
    ef_dora: { traits: 'Warm · Clear · Friendly', uses: 'Spanish fiction, stories & everyday reading', intro: 'Warm, clear and friendly Spanish narration. Well suited for stories, novels and everyday reading.' },
    em_alex: { traits: 'Calm · Clear · Balanced', uses: 'Spanish fiction, articles & informative reading', intro: 'Calm, clear and balanced Spanish narration. Good for stories, articles and informative books.' },
    ff_siwis: { traits: 'Soft · Clear · Gentle', uses: 'French fiction, classics & relaxed listening', intro: 'Soft, clear and gentle French narration. A good fit for novels, classics and relaxed listening.' },
    hf_alpha: { traits: 'Clear · Warm · Natural', uses: 'Hindi fiction, stories & everyday reading', intro: 'Clear, warm and natural Hindi narration. Good for stories, novels and everyday reading.' },
    if_sara: { traits: 'Bright · Clear · Expressive', uses: 'Italian fiction, stories & everyday reading', intro: 'Bright, clear and expressive Italian narration. Works well for stories, novels and everyday reading.' },
    pf_dora: { traits: 'Warm · Clear · Friendly', uses: 'Portuguese fiction, stories & everyday reading', intro: 'Warm, clear and friendly Brazilian Portuguese narration. Good for stories, novels and everyday reading.' },
    pm_alex: { traits: 'Calm · Clear · Steady', uses: 'Portuguese fiction, articles & informative reading', intro: 'Calm, clear and steady Brazilian Portuguese narration. Suited to stories, articles and informative books.' },
    pm_santa: { traits: 'Soft · Warm · Comforting', uses: 'Portuguese novels, reflection & cosy listening', intro: 'Soft, warm and comforting Brazilian Portuguese narration. Pleasant for novels, reflection and winding down.' }
  };
  var BUNDLED_FOREIGN_SAMPLES = { ef_dora: 1, em_alex: 1, ff_siwis: 1, hf_alpha: 1, if_sara: 1, pf_dora: 1, pm_alex: 1, pm_santa: 1 };
  Object.entries(foreign).forEach(function (entry) {
    var id = entry[0], spec = entry[1];
    KOKORO_PROFILES[id] = FOREIGN_PROFILES[id] || { traits: spec[1], uses: '', intro: spec[1] + ' narration' };
    if (BUNDLED_FOREIGN_SAMPLES[id]) {
      KOKORO_SAMPLES['kokoro:' + id] = 'voice-samples/kokoro-' + id + '.wav?v=1';
      KOKORO_COMMON_SAMPLES['kokoro:' + id] = 'voice-samples/kokoro-' + id + '-common.wav?v=1';
    }
  });
  var PIPER_SAMPLES = {}, PIPER_COMMON_SAMPLES = {};
  Object.entries((window.echoPiperArabic && window.echoPiperArabic.voices) || {}).forEach(function (entry) {
    var id = entry[0], info = entry[1];
    var key = /^piper:/.test(id) ? id : 'piper:' + id;
    if (info.introSample) PIPER_SAMPLES[key] = info.introSample;
    if (info.commonSample) PIPER_COMMON_SAMPLES[key] = info.commonSample;
  });
  function detectBookLanguage() {
    var book = (typeof activeBook !== 'undefined' && activeBook) || null;
    if (!book && typeof state === 'object' && state && Array.isArray(state.books) && state.player) {
      book = state.books.find(function (b) { return b && b.id === state.player; }) || null;
    }
    var sample = String(book && book.text || '').slice(0, 1200).toLowerCase();
    var metadata = String(book && (book.language || book.lang) || '').toLowerCase().split(/[-_]/)[0];
    var labels = { es:'Spanish', fr:'French', it:'Italian', pt:'Portuguese', hi:'Hindi', en:'English', de:'German', af:'Afrikaans', ar:'Arabic', zh:'Chinese', ja:'Japanese', ko:'Korean' };
    if (Object.hasOwn(labels,metadata)) return { code:metadata, label:labels[metadata] };
    if (/[\u0900-\u097f]{3}/.test(sample)) return { code:'hi', label:'Hindi' };
    if (/[\u0600-\u06ff]{3}/.test(sample)) return { code:'ar', label:'Arabic' };
    if (/[\uac00-\ud7af]{2}/.test(sample)) return { code:'ko', label:'Korean' };
    if (/[\u3040-\u30ff]{2}/.test(sample)) return { code:'ja', label:'Japanese' };
    if (/[\u4e00-\u9fff]{3}/.test(sample)) return { code:'zh', label:'Chinese' };
    if (!sample.trim()) return { code: 'en', label: 'English' };
    var scores = {
      es: (sample.match(/\b(el|la|los|las|que|de|en|por|para|con|una|es)\b/g) || []).length,
      fr: (sample.match(/\b(le|la|les|des|et|est|dans|pour|avec|une|qui|pas)\b/g) || []).length,
      pt: (sample.match(/\b(o|a|os|as|que|de|em|para|com|uma|não|por)\b/g) || []).length,
      de: (sample.match(/\b(der|die|das|und|ist|ein|eine|nicht|mit|auf|für)\b/g) || []).length,
      it: (sample.match(/\b(il|la|le|che|di|per|con|una|non|sono|nel)\b/g) || []).length,
      af: (sample.match(/\b(die|van|en|is|het|nie|met|vir|dat|op|baie|boek|hierdie)\b/g) || []).length,
      en: (sample.match(/\b(the|and|that|with|for|was|not|from|this|have|you)\b/g) || []).length
    };
    var best = 'en', bestScore = scores.en;
    Object.keys(scores).forEach(function (code) {
      if (code !== 'en' && scores[code] > bestScore + 2) { best = code; bestScore = scores[code]; }
    });
    var names = { en: 'English', es: 'Spanish', fr: 'French', pt: 'Portuguese', de: 'German', it: 'Italian', af: 'Afrikaans', ar: 'Arabic', zh: 'Chinese', ja: 'Japanese', ko: 'Korean' };
    return { code: best, label: names[best] || 'English' };
  }

  function langCodeFor(item) {
    if (item.kind === 'piper') {
      var piper = window.echoPiperArabic && window.echoPiperArabic.voices && window.echoPiperArabic.voices[item.value];
      return (piper && piper.code) || 'ar';
    }
    if (item.kind === 'kokoro') {
      var spec = foreign[item.value.slice(7)];
      return spec ? spec[0].split('-')[0] : 'en';
    }
    var raw = String(item.lang || '').toLowerCase();
    var m = raw.match(/\b([a-z]{2})(?:[-_][a-z]{2})?\b/);
    if (m) return m[1];
    if (/spanish|español/i.test(raw)) return 'es';
    if (/french|français/i.test(raw)) return 'fr';
    if (/portuguese|português/i.test(raw)) return 'pt';
    if (/german|deutsch/i.test(raw)) return 'de';
    if (/italian|italiano/i.test(raw)) return 'it';
    return 'en';
  }
  function icon(name, size) { return typeof uiIcon === 'function' ? uiIcon(name, size || 16) : ''; }
  function escHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  function nativeSelect() {
    // A closed reader retains its previous book and select in the DOM.
    var profile = document.querySelector('#voice-setting');
    if (profile && !document.querySelector('#reader-dialog[open]')) return profile;
    return document.querySelector('#reader-voice');
  }
  function statusNode() { return dialog ? dialog.querySelector('[data-voice-picker-status]') : null; }
  function playButton(value) {
    if (!dialog) return null;
    var escaped = window.CSS && CSS.escape ? CSS.escape(value) : String(value).replace(/["\\]/g, '\\$&');
    return dialog.querySelector('[data-voice-play="' + escaped + '"]');
  }

  function describe(option, groupLabel) {
    var raw = (option.textContent || '').trim();
    var group = (groupLabel || '').trim();
    var value = option.value || '';
    var name = raw, lang = '', tag = '', kind = 'device', preview = true;
    if (!/^piper:/.test(value) && (/^kokoro:/.test(value) || /kokoro/i.test(raw) || /kokoro/i.test(group))) {
      var rest = raw.replace(/^[^·]*·\s*/, '').trim();
      var match = rest.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
      name = match ? match[1] : (rest || raw);
      lang = match ? match[2] : 'English';
      tag = 'Kokoro AI · On device';
      kind = 'kokoro';
    } else if (/^piper:/.test(value) || /piper/i.test(group)) {
      var piperInfo = window.echoPiperArabic && window.echoPiperArabic.voices && window.echoPiperArabic.voices[value];
      name = piperInfo ? piperInfo.name : raw.replace(/^[^·]*·\s*/, '').trim();
      lang = piperInfo ? piperInfo.lang : 'Arabic';
      tag = 'Piper AI · On device';
      kind = 'piper';
      preview = true;
      var pTraits = piperInfo ? piperInfo.traits : '';
      var pUses = piperInfo ? piperInfo.uses : '';
      var pDesc = piperInfo ? piperInfo.intro : '';
      return { value: value, name: name, lang: lang, tag: tag, group: group, kind: kind, preview: preview, traits: pTraits, uses: pUses, description: pDesc, intro: pTraits };
    } else if (/^cloud:/.test(value) || /google/i.test(group)) {
      var cloud = raw.split(' · ');
      name = cloud[0] || raw;
      lang = cloud.slice(1).join(' · ') || 'Cloud voice';
      tag = 'Google narration';
      kind = 'google';
      preview = false;
    } else {
      var device = raw.split(' · ');
      name = device[0] || raw;
      lang = device.slice(1).join(' · ') || '';
      tag = 'Device voice';
    }
    var traits = '', uses = '', description = '', intro = '';
    if (kind === 'kokoro') {
      var profile = KOKORO_PROFILES[value.replace(/^kokoro:/, '')];
      if (profile) { traits = profile.traits; uses = profile.uses; description = profile.intro || ''; intro = profile.traits || ''; }
    }
    return { value: value, name: name, lang: lang, tag: tag, group: group, kind: kind, preview: preview, traits: traits, uses: uses, description: description, intro: intro };
  }

  function collect(select) {
    var items = [];
    Array.prototype.forEach.call(select.children, function (node) {
      if (node.tagName === 'OPTGROUP') {
        var label = node.label || 'Voices';
        Array.prototype.forEach.call(node.children, function (option) {
          if (option.tagName === 'OPTION') items.push(describe(option, label));
        });
      } else if (node.tagName === 'OPTION') {
        items.push(describe(node, 'Device voices'));
      }
    });
    return items;
  }

  function rowHtml(item) {
    var applied = item.value === pending;
    var playLabel = previewMode === 'common' ? 'Preview ' + item.name + ' with the same sentence' : 'Preview ' + item.name;
    var play = item.preview
      ? '<button type="button" class="voice-row-play" data-voice-play="' + escHtml(item.value) + '" data-voice-name="' + escHtml(item.name) + '" aria-label="' + escHtml(playLabel) + '">' +
        '<span class="voice-row-play-icon" aria-hidden="true">' + icon('play', 14) + '</span>' +
        '<span class="voice-row-play-spinner" aria-hidden="true"></span>' +
        '<span class="voice-row-play-state" aria-hidden="true"></span></button>'
      : '';
    var meta = (item.kind === 'kokoro' || item.kind === 'piper') && item.traits
      ? '<div class="voice-row-title"><strong>' + escHtml(item.name) + '</strong><span class="voice-row-lang">' + escHtml(item.lang || 'English') + '</span></div>' +
        '<small>' + escHtml(item.intro || item.traits) + '</small>' +
        '<small class="voice-row-use">' + escHtml(item.uses) + '</small>'
      : '<div class="voice-row-title"><strong>' + escHtml(item.name) + '</strong>' + (item.lang ? '<span class="voice-row-lang">' + escHtml(item.lang) + '</span>' : '') + '</div>';
    return '<div class="voice-row' + (applied ? ' is-selected' : '') + '" data-voice-row="' + escHtml(item.value) + '">' +
      '<button type="button" class="voice-row-select" data-voice-select="' + escHtml(item.value) + '" aria-pressed="' + (applied ? 'true' : 'false') + '">' +
      '<span class="voice-row-picked" aria-hidden="true">' + (applied ? icon('check', 14) : '') + '</span>' +
      '<span class="voice-row-meta">' + meta + '</span></button>' + play + '</div>';
  }

  function ensureDialog() {
    if (dialog) return dialog;
    dialog = document.createElement('dialog');
    dialog.id = 'voice-picker-dialog';
    dialog.className = 'voice-picker-dialog';
    dialog.setAttribute('aria-labelledby', 'voice-picker-title');
    dialog.innerHTML = '<div class="voice-picker-sheet">' +
      '<header class="voice-picker-head">' +
      '<button type="button" class="voice-picker-close" data-voice-picker-close aria-label="Close voice settings">' + icon('close', 18) + '</button>' +
      '<div class="voice-picker-heading"><h2 id="voice-picker-title">Voice settings</h2>' +
      '<p>Tap play to preview a narrator.</p></div></header>' +
      '<div class="voice-picker-body"><div class="voice-picker-tools">' +
      '<section class="voice-current" data-voice-overview aria-label="Current narrator"></section>' +
      '<label class="voice-picker-search">' + icon('search', 16) +
      '<input type="search" data-voice-search placeholder="Search voices" aria-label="Search voices" autocomplete="off"></label>' +
      '<div class="voice-filters" role="group" aria-label="Filter voices" data-voice-filters></div>' +
      '<div class="voice-lang-bar" data-voice-lang-bar></div>' +
      '<div class="voice-preview-mode" role="group" aria-label="Preview sample type">' +
      '<span>Preview</span>' +
      '<button type="button" data-voice-mode="intro" aria-pressed="true">Introduction</button>' +
      '<button type="button" data-voice-mode="common" aria-pressed="false">Same sentence</button></div></div>' +
      '<div class="voice-picker-list" data-voice-list></div></div>' +
      '<footer class="voice-picker-foot"><span class="voice-picker-status" role="status" aria-live="polite" data-voice-picker-status></span>' +
      '<button type="button" class="voice-picker-apply" data-voice-picker-apply>Apply voice</button></footer></div>';
    dialog.addEventListener('click', function (event) { if (event.target === dialog) close(); });
    dialog.addEventListener('cancel', function (event) { event.preventDefault(); close(); });
    dialog.addEventListener('close', stopAllPreviews);
    dialog.addEventListener('close', function () {
      pending = null;
      syncTrigger();
      if (opener && opener.isConnected && opener.offsetParent !== null) opener.focus({ preventScroll: true });
      opener = null;
    });
    dialog.addEventListener('input', function (event) {
      if (event.target && event.target.matches && event.target.matches('[data-voice-search]')) {
        if (previewingValue) stopAllPreviews();
        renderList();
        updateModeButtons();
      }
    });
    dialog.addEventListener('keydown', function (event) {
      var play = event.target && event.target.closest ? event.target.closest('[data-voice-play]') : null;
      if (play && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); playVoice(play.dataset.voicePlay); }
    });
    document.body.appendChild(dialog);
    return dialog;
  }

  function filtersHtml(items) {
    var kinds = {};
    items.forEach(function (item) { kinds[item.kind] = (kinds[item.kind] || 0) + 1; });
    var entries = [['all', 'All']];
    if (kinds.kokoro) entries.push(['kokoro', 'Kokoro AI']);
    if (kinds.piper) entries.push(['piper', 'Piper AI']);
    if (kinds.device) entries.push(['device', 'Device']);
    if (kinds.google) entries.push(['google', 'Google']);
    return entries.map(function (entry) {
      var on = filterType === entry[0];
      return '<button type="button" class="voice-filter' + (on ? ' is-active' : '') + '" data-voice-filter="' + entry[0] + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + entry[1] + '</button>';
    }).join('');
  }

  function renderFilters(items) {
    var holder = dialog.querySelector('[data-voice-filters]');
    if (!holder) return;
    holder.innerHTML = filtersHtml(items);
    holder.hidden = !items.length;
    var langBar = dialog.querySelector('[data-voice-lang-bar]');
    if (langBar) {
      var activeCode = languageFilter === 'auto' ? detectedLang.code : languageFilter;
      var names = { en: 'English', af: 'Afrikaans', es: 'Spanish', fr: 'French', pt: 'Portuguese', hi: 'Hindi', it: 'Italian', de: 'German', ar: 'Arabic', zh: 'Chinese', ja: 'Japanese', ko: 'Korean' };
      var order = ['en', 'af', 'es', 'fr', 'pt', 'hi', 'it', 'ar', 'ko', 'zh', 'ja', 'de'];
      var present = {};
      items.forEach(function (item) {
        if (!item.value) return;
        var code = langCodeFor(item);
        if (code) present[code] = true;
      });
      var opts = [['all', 'All languages']];
      if (detectedLang) opts.unshift(['auto', 'Book: ' + detectedLang.label]);
      order.forEach(function (code) { if (present[code]) opts.push([code, names[code] || code]); });
      Object.keys(present).forEach(function (code) { if (order.indexOf(code) === -1) opts.push([code, names[code] || code]); });
      var missing = activeCode !== 'all' && !present[activeCode];
      var note = missing && languageFilter === 'auto'
        ? '<span class="voice-lang-note">No narrator for ' + escHtml(detectedLang.label) + ' yet. Showing all voices.</span>'
        : missing && activeCode !== 'en'
          ? '<span class="voice-lang-note">No voice for ' + escHtml(names[activeCode] || activeCode) + ' yet. Choose another language.</span>'
          : '';
      langBar.innerHTML = '<label class="voice-lang-select"><span>Language</span><select data-voice-lang aria-label="Narration language">' +
        opts.map(function (o) { return '<option value="' + o[0] + '"' + (languageFilter === o[0] ? ' selected' : '') + '>' + escHtml(o[1]) + '</option>'; }).join('') +
        '</select></label>' + note;
    }
  }

  function updateModeButtons() {
    if (!dialog) return;
    Array.prototype.forEach.call(dialog.querySelectorAll('[data-voice-mode]'), function (button) {
      var on = button.dataset.voiceMode === previewMode;
      button.classList.toggle('is-active', on);
      button.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function hasLanguage(items, code) {
    return items.some(function (item) { return item.value && langCodeFor(item) === code; });
  }

  function renderList(keepPosition) {
    var select = nativeSelect();
    var list = dialog && dialog.querySelector('[data-voice-list]');
    if (!select || !list) return;
    var search = dialog.querySelector('[data-voice-search]');
    var needle = String(search ? search.value : '').trim().toLowerCase();
    var items = collect(select);
    renderFilters(items);
    var activeLang = languageFilter === 'auto' ? detectedLang.code : languageFilter;
    if (languageFilter === 'auto' && activeLang !== 'all' && !hasLanguage(items, activeLang)) activeLang = 'all';
    var html = '', group = null, shown = 0;
    items.forEach(function (item) {
      if (filterType !== 'all' && item.kind !== filterType) return;
      if (activeLang !== 'all' && item.kind === 'kokoro' && langCodeFor(item) !== activeLang) return;
      if (activeLang !== 'all' && item.kind !== 'kokoro' && item.value && langCodeFor(item) !== activeLang) return;
      if (needle && (item.name + ' ' + item.lang + ' ' + item.tag + ' ' + item.group).toLowerCase().indexOf(needle) === -1) return;
      var heading = item.kind === 'kokoro' ? 'Kokoro AI · On device' : item.kind === 'piper' ? 'Piper AI · Multilingual (On device)' : item.kind === 'google' ? 'Google narration' : 'Device voices';
      if (heading !== group) { group = heading; html += '<h3 class="voice-group-title">' + escHtml(heading) + '</h3>'; }
      html += rowHtml(item);
      shown++;
    });
    list.innerHTML = shown ? html : '<div class="voice-picker-empty">' + (activeLang !== 'all' && !hasLanguage(items, activeLang) ? 'No voices for this language yet. Choose All languages or another language.' : 'No voice matches your search.') + '</div>';
    if (dialog.open && !keepPosition) list.scrollTop = 0;
  }

  function updateOverview() {
    var holder = dialog && dialog.querySelector('[data-voice-overview]');
    var select = nativeSelect();
    if (!holder || !select) return;
    var option = select.options[select.selectedIndex];
    if (!option || !option.value && !option.textContent) {
      holder.innerHTML = '<div class="voice-current-meta"><small>Current narrator</small><strong>Device default voice</strong></div>';
      return;
    }
    var info = describe(option, '');
    var detail = info.kind === 'kokoro' ? info.lang + ' · Kokoro AI' : [info.lang, info.tag].filter(Boolean).join(' · ');
    var note = info.description ? '<small class="voice-current-desc">' + escHtml(info.description) + '</small>' : '';
    holder.innerHTML = '<div class="voice-current-meta"><small>Current narrator</small>' +
      '<div class="voice-current-top"><strong data-voice-current-name>' + escHtml(info.name) + '</strong>' +
      '<span>' + escHtml(detail) + '</span></div>' + note + '</div>';
  }

  function refreshSelection() {
    if (!dialog) return;
    var select = nativeSelect();
    var applied = select ? select.value : '';
    Array.prototype.forEach.call(dialog.querySelectorAll('[data-voice-row]'), function (row) {
      var value = row.dataset.voiceRow;
      var on = value === pending;
      row.classList.toggle('is-selected', on);
      row.classList.toggle('is-applied', value === applied);
      var button = row.querySelector('[data-voice-select]');
      if (button) button.setAttribute('aria-pressed', on ? 'true' : 'false');
      var picked = row.querySelector('.voice-row-picked');
      if (picked) picked.innerHTML = on ? icon('check', 14) : '';
    });
    var apply = dialog.querySelector('[data-voice-picker-apply]');
    if (apply) {
      var changed = pending !== null && pending !== applied;
      apply.textContent = changed ? 'Apply voice' : 'Done';
      apply.classList.toggle('is-changed', changed);
    }
  }

  function syncTrigger() {
    var select = nativeSelect();
    if (!select) return;
    var option = select.options[select.selectedIndex];
    var label = 'Choose a voice';
    if (option) {
      var info = describe(option, '');
      label = info.tag === 'Device voice' ? info.name : info.name + ' · ' + info.tag.replace(/ · .*/, '');
    }
    Array.prototype.forEach.call(document.querySelectorAll('[data-voice-current]'), function (node) {
      node.textContent = label;
    });
  }

  function open(button) {
    var select = nativeSelect();
    if (!select) return;
    opener = button || null;
    pending = select.value;
    filterType = 'all';
    detectedLang = select.id === 'voice-setting' ? null : detectBookLanguage();
    languageFilter = detectedLang ? 'auto' : 'all';
    previewMode = 'intro';
    stopAllPreviews();
    var sheet = ensureDialog();
    var search = sheet.querySelector('[data-voice-search]');
    if (search) search.value = '';
    renderList();
    updateModeButtons();
    updateOverview();
    refreshSelection();
    syncTrigger();
    setStatus('');
    if (!sheet.open) sheet.showModal();
    // Scroll only the results, leaving Close and Apply in place. Start at a whole row.
    var body = sheet.querySelector('.voice-picker-body');
    if (body) body.scrollTop = 0;
    var tools = sheet.querySelector('.voice-picker-tools');
    if (tools) tools.scrollTop = 0;
    var list = sheet.querySelector('[data-voice-list]');
    // A hidden dialog retains its last scroll offset until it is shown.
    list.scrollTop = 0;
    var selectedRow = sheet.querySelector('.voice-row.is-selected');
    if (selectedRow) {
      var scroller = list.scrollHeight > list.clientHeight ? list : body;
      var area = scroller.getBoundingClientRect();
      var row = selectedRow.getBoundingClientRect();
      if (row.bottom > area.bottom) {
        var start = selectedRow.previousElementSibling || selectedRow;
        var top = start.getBoundingClientRect().top;
        scroller.scrollTop = (row.bottom - top <= area.height ? top : row.top) - area.top;
      }
    }
    var closeButton = sheet.querySelector('[data-voice-picker-close]');
    if (closeButton) closeButton.focus({ preventScroll: true });
  }

  function stopAllPreviews() {
    previewToken++;
    if (previewAudio) {
      try {
        previewAudio.pause();
        previewAudio.removeAttribute('src');
        previewAudio.load();
      } catch (error) {}
      previewAudio = null;
    }
    if (previewBufferSource) {
      try { previewBufferSource.onended = null; previewBufferSource.stop(); previewBufferSource.disconnect(); } catch (error) {}
      previewBufferSource = null;
    }
    // The reader uses this same speech queue. Browsing settings must not stop a book.
    if (deviceSample && window.speechSynthesis && (window.speechSynthesis.speaking || window.speechSynthesis.pending)) {
      window.speechSynthesis.cancel();
    }
    deviceSample = null;
    if (window.echoKokoro && typeof window.echoKokoro.stopPreview === 'function') window.echoKokoro.stopPreview();
    previewingValue = '';
    clearRowStates();
    setStatus('');
  }

  function close() {
    if (dialog && dialog.open) dialog.close();
  }

  function choose(value) {
    var select = nativeSelect();
    if (!select) return false;
    if (select.value !== value) {
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      // The change can be refused, for example when Kokoro setup is cancelled.
      if (select.value !== value) {
        syncTrigger();
        setStatus('That voice was not applied. Choose another voice or try again.', true);
        return false;
      }
    }
    syncTrigger();
    return true;
  }

  function applyVoice() {
    var select = nativeSelect();
    if (!select) return;
    var previous = select.value;
    if (pending !== null && select.value !== pending && !choose(pending)) return;
    var chosen = select.value;
    pending = chosen;
    close();
    if (previous !== chosen && window.echoAudiobook && typeof window.echoAudiobook.checkNarratorSwitch === 'function') {
      var bookId = (select.id !== 'voice-setting' && typeof activeBook !== 'undefined' && activeBook && activeBook.id) || (typeof state === 'object' && state && state.player) || '';
      if (bookId) window.echoAudiobook.checkNarratorSwitch(bookId, previous, chosen).catch(function () {});
    }
  }

  function setStatus(text, isError) {
    var node = statusNode();
    if (!node) return;
    node.textContent = text || '';
    node.classList.toggle('is-error', Boolean(text && isError));
  }

  function clearRowStates() {
    if (!dialog) return;
    Array.prototype.forEach.call(dialog.querySelectorAll('.voice-row-play'), function (button) {
      button.classList.remove('is-loading', 'is-playing', 'is-error');
      button.removeAttribute('aria-busy');
      button.removeAttribute('aria-pressed');
      var name = button.dataset.voiceName || 'voice';
      button.setAttribute('aria-label', previewMode === 'common' ? 'Preview ' + name + ' with the same sentence' : 'Preview ' + name);
      var iconNode = button.querySelector('.voice-row-play-icon');
      if (iconNode) iconNode.innerHTML = icon('play', 15);
      var state = button.querySelector('.voice-row-play-state');
      if (state) state.textContent = '';
    });
  }

  function markRow(value, phase) {
    if (!dialog) return;
    clearRowStates();
    if (!value || !phase) return;
    var button = playButton(value);
    if (!button) return;
    button.classList.add('is-' + phase);
    var name = button.dataset.voiceName || 'voice';
    if (phase === 'loading') button.setAttribute('aria-busy', 'true');
    if (phase === 'playing') {
      button.setAttribute('aria-pressed', 'true');
      button.setAttribute('aria-label', 'Stop preview of ' + name);
      var iconNode = button.querySelector('.voice-row-play-icon');
      if (iconNode) iconNode.innerHTML = icon('pause', 15);
    }
  }

  function deviceIntro(value) {
    var select = nativeSelect();
    var option = null;
    if (select) {
      for (var i = 0; i < select.options.length; i++) {
        if (select.options[i].value === value) { option = select.options[i]; break; }
      }
    }
    var info = option ? describe(option, '') : null;
    var rawName = info ? info.name : (value || 'this voice');
    var name = rawName.replace(/^(Microsoft|Google|Apple|Samsung|Android)\s+/i, '').split(/\s+-\s+/)[0].trim() || rawName;
    var check = (rawName + ' ' + (info ? info.lang : '')).toLowerCase();
    var british = /uk|british/.test(check) || /^en[-_]gb/i.test(info ? (info.lang || '') : '');
    var trait;
    if (british && /\bfemale\b/.test(check)) trait = 'I sound crisp, bright and British.';
    else if (british && /\bmale\b/.test(check)) trait = 'I sound clear, calm and British.';
    else if (/\b(david|mark|ryan|guy|male|george|james|daniel|thomas)\b/.test(check)) trait = 'I sound steady, clear and calm.';
    else if (/\b(zira|hazel|susan|female|samantha|victoria|karen|moira|tessa|fiona|serena|kate)\b/.test(check)) trait = 'I sound warm, clear and friendly.';
    else if (/\b(us english|american)\b|en[-_]us/i.test(check)) trait = 'I sound clear, friendly and American.';
    else trait = 'I sound clear and natural on this device.';
    return 'Hi, I\'m ' + name + '. ' + trait;
  }

  function devicePreview(value) {
    var token = previewToken;
    function current() { return dialog && dialog.open && token === previewToken && previewingValue === value; }
    var synth = window.speechSynthesis;
    if (!synth || typeof SpeechSynthesisUtterance !== 'function') {
      setStatus('Voice previews are not available in this browser.', true);
      markRow(value, 'error');
      return;
    }
    if (synth.speaking || synth.pending) {
      previewingValue = '';
      setStatus('Pause narration to preview a device voice.');
      return;
    }
    var voices = [];
    try { voices = (typeof voiceList !== 'undefined' && Array.isArray(voiceList) && voiceList.length) ? voiceList : synth.getVoices(); } catch (error) { voices = []; }
    var voice = null;
    for (var i = 0; i < voices.length; i++) {
      if (voices[i].voiceURI === value || voices[i].name === value) { voice = voices[i]; break; }
    }
    var utterance = new SpeechSynthesisUtterance(previewMode === 'common' ? COMMON_SENTENCE : deviceIntro(value));
    var speed = 1;
    try { speed = Number(state.speed) || 1; } catch (error) { speed = 1; }
    if (voice) utterance.voice = voice;
    utterance.rate = speed;
    utterance.onstart = function () {
      if (!current()) return;
      markRow(value, 'playing');
      setStatus('Playing a short sample…');
    };
    utterance.onend = function () {
      if (deviceSample === utterance) deviceSample = null;
      if (!current()) return;
      previewingValue = '';
      clearRowStates();
      setStatus('');
    };
    utterance.onerror = function () {
      if (deviceSample === utterance) deviceSample = null;
      if (!current()) return;
      markRow(value, 'error');
      setStatus('Could not play this sample. Please try again.', true);
    };
    markRow(value, 'loading');
    setStatus('Loading sample…');
    deviceSample = utterance;
    synth.speak(utterance);
  }

  function describeMediaError(audio, err) {
    if (err && err.name === 'NotAllowedError') return 'Browser blocked audio playback. Click play again.';
    if (err && err.name === 'AbortError') return '';
    var code = audio && audio.error ? audio.error.code : 0;
    if (code === 2) return 'Network error loading this sample.';
    if (code === 3) return 'This browser could not decode this sample.';
    if (code === 4 || (err && err.name === 'NotSupportedError')) return 'Audio format not supported in this browser.';
    return '';
  }

  function webAudioPreview(value, source, current, onDone, onError, playingText) {
    var AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx || typeof fetch !== 'function') { onError('unavailable'); return; }
    fetch(source, { cache: 'default' }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.arrayBuffer();
    }).then(function (buf) {
      if (!current()) return null;
      previewAudioCtx = previewAudioCtx || new AudioCtx();
      return previewAudioCtx.resume().catch(function () {}).then(function () {
        return previewAudioCtx.decodeAudioData(buf);
      });
    }).then(function (decoded) {
      if (!decoded || !current()) return;
      var srcNode = previewAudioCtx.createBufferSource();
      srcNode.buffer = decoded;
      srcNode.connect(previewAudioCtx.destination);
      previewBufferSource = srcNode;
      srcNode.onended = function () {
        if (!current()) return;
        previewBufferSource = null;
        onDone();
      };
      srcNode.start(0);
      markRow(value, 'playing');
      setStatus(playingText || 'Playing a short sample…');
    }).catch(function (err) {
      if (!current()) return;
      onError(err && err.message || String(err || 'decode failed'));
    });
  }

  function audioPreview(value, source, missingHint, onMissing, playingText) {
    var token = previewToken;
    function current() { return dialog && dialog.open && token === previewToken && previewingValue === value; }
    var audio = new Audio(source);
    audio.preload = 'auto';
    previewAudio = audio;
    var failed = false;
    function fail(err) {
      if (failed || !current()) return;
      // Ignore transient AbortError when user switches/pauses quickly.
      if (err && err.name === 'AbortError') return;
      failed = true;
      var detail = describeMediaError(audio, err);
      var code = audio && audio.error ? audio.error.code : 0;
      previewAudio = null;
      try { audio.pause(); audio.removeAttribute('src'); audio.load(); } catch (error) {}
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('Voice preview failed', source, code, err && err.name || '', err && err.message || '');
      }
      if (typeof onMissing === 'function') { onMissing(detail, code, err); return; }
      markRow(value, 'error');
      setStatus(detail || missingHint || 'Could not play this sample. Please try again.', true);
    }
    audio.addEventListener('playing', function () {
      if (!current()) return;
      markRow(value, 'playing');
      setStatus(playingText || (previewMode === 'common' ? 'Playing comparison sentence…' : 'Playing a short sample…'));
    });
    audio.addEventListener('ended', function () {
      if (!current()) return;
      previewingValue = '';
      previewAudio = null;
      clearRowStates();
      setStatus('');
    });
    audio.addEventListener('error', function () { fail(); });
    markRow(value, 'loading');
    setStatus('Loading sample…');
    try {
      var attempt = audio.play();
      if (attempt && typeof attempt.catch === 'function') attempt.catch(fail);
    } catch (error) { fail(error); }
  }

  function playVoice(value) {
    if (!value) return;
    if (!dialog || !dialog.open) return;
    var active = previewingValue === value ? playButton(value) : null;
    if (active && (active.classList.contains('is-playing') || active.classList.contains('is-loading'))) {
      stopAllPreviews();
      return;
    }
    // Only one preview plays at a time, and previewing never changes the selection.
    stopAllPreviews();
    previewingValue = value;
    if (/^piper:/.test(value)) {
      var piperSource = previewMode === 'common' ? PIPER_COMMON_SAMPLES[value] : PIPER_SAMPLES[value];
      if (!piperSource) {
        previewingValue = '';
        markRow(value, 'error');
        setStatus('This voice has no preview sample yet.', true);
        return;
      }
      var piperToken = previewToken;
      var isPiperCurrent = function () { return dialog && dialog.open && piperToken === previewToken && previewingValue === value; };
      var piperPlaying = previewMode === 'common' ? 'Playing comparison sentence…' : 'Playing a short sample…';
      audioPreview(value, piperSource, 'Could not play this sample. Please try again.', function (detail) {
        webAudioPreview(value, piperSource, isPiperCurrent, function () {
          previewingValue = ''; clearRowStates(); setStatus('');
        }, function () {
          previewingValue = '';
          markRow(value, 'error');
          setStatus(detail || 'Could not play this sample. Please try again.', true);
        }, piperPlaying);
      }, piperPlaying);
      return;
    }
    if (/^cloud:/.test(value)) {
      previewingValue = '';
      setStatus('Previews are not available for Google narration voices.', true);
      return;
    }
    if (/^kokoro:/.test(value)) {
      var source = previewMode === 'common' ? KOKORO_COMMON_SAMPLES[value] : KOKORO_SAMPLES[value];
      if (!source) {
        previewingValue = '';
        markRow(value, 'error');
        setStatus('This voice has no preview sample yet.', true);
        return;
      }
      var token = previewToken;
      var isCurrent = function () { return dialog && dialog.open && token === previewToken && previewingValue === value; };
      if (previewMode === 'common') {
        var btn = playButton(value);
        var label = btn && btn.dataset.voiceName ? btn.dataset.voiceName : 'this voice';
        audioPreview(value, source, '', function (detail) {
          // Try Web Audio fallback before reporting missing/error.
          webAudioPreview(value, source, isCurrent, function () {
            previewingValue = ''; clearRowStates(); setStatus('');
          }, function () {
            if (!foreign[value.slice(7)] && window.echoKokoro && typeof window.echoKokoro.isReady === 'function' && window.echoKokoro.isReady()) {
              markRow(value, 'loading');
              setStatus('Generating comparison sentence with loaded Kokoro model…');
              window.echoKokoro.preview(value, COMMON_SENTENCE, {
                onPlay: function () { if (isCurrent()) { markRow(value, 'playing'); setStatus('Playing comparison sentence…'); } },
                onEnd: function () { if (isCurrent()) { previewingValue = ''; clearRowStates(); setStatus(''); } },
                onError: function () { if (isCurrent()) { markRow(value, 'error'); setStatus('Could not generate the comparison sentence. Please try again.', true); } }
              });
              return;
            }
            previewingValue = '';
            markRow(value, 'error');
            setStatus(detail || ('Same-sentence clip for ' + label + ' could not be played. Switch to Introduction to preview without downloading Kokoro.'), true);
          }, 'Playing comparison sentence…');
        }, 'Playing comparison sentence…');
        return;
      }
      audioPreview(value, source, 'Could not play this sample. Please try again.', function (detail) {
        // Fallback 1: Web Audio decode of the intro MP3 (bypasses HTMLAudioElement range/no-store quirks).
        webAudioPreview(value, source, isCurrent, function () {
          previewingValue = ''; clearRowStates(); setStatus('');
        }, function () {
          // Fallback 2: Play the matching 16-bit PCM WAV sample (works even in VS Code Simple Browser / Electron without MP3 codecs).
          var wavFallback = KOKORO_COMMON_SAMPLES[value];
          if (wavFallback) {
            audioPreview(value, wavFallback, '', function (wavDetail) {
              webAudioPreview(value, wavFallback, isCurrent, function () {
                previewingValue = ''; clearRowStates(); setStatus('');
              }, function () {
                previewingValue = '';
                markRow(value, 'error');
                setStatus(wavDetail || detail || 'Could not play this sample. Please try again.', true);
              }, 'Playing WAV preview (MP3 unavailable in this browser)…');
            }, 'Playing WAV preview (MP3 unavailable in this browser)…');
            return;
          }
          previewingValue = '';
          markRow(value, 'error');
          setStatus(detail || 'Could not play this sample. Please try again.', true);
        }, 'Playing a short sample…');
      }, 'Playing a short sample…');
      return;
    }
    devicePreview(value);
  }

  document.addEventListener('click', function (event) {
    if (!event.target || typeof event.target.closest !== 'function') return;
    var openButton = event.target.closest('[data-voice-picker-open]');
    if (openButton) { open(openButton); return; }
    if (!dialog || !dialog.contains(event.target)) return;
    if (event.target.closest('[data-voice-picker-close]')) { close(); return; }
    if (event.target.closest('[data-voice-picker-apply]')) { applyVoice(); return; }
    var filterButton = event.target.closest('[data-voice-filter]');
    if (filterButton) {
      if (previewingValue) stopAllPreviews();
      filterType = filterButton.dataset.voiceFilter || 'all';
      renderList();
      updateModeButtons();
      return;
    }
    var modeButton = event.target.closest('[data-voice-mode]');
    if (modeButton) {
      var nextMode = modeButton.dataset.voiceMode === 'common' ? 'common' : 'intro';
      if (nextMode === previewMode) return;
      if (previewingValue) stopAllPreviews();
      previewMode = nextMode;
      renderList(true);
      updateModeButtons();
      return;
    }
    var play = event.target.closest('[data-voice-play]');
    if (play) { playVoice(play.dataset.voicePlay); return; }
    var pick = event.target.closest('[data-voice-select]');
    if (pick) {
      var value = pick.dataset.voiceSelect;
      if (value === pending) return;
      stopAllPreviews();
      pending = value;
      refreshSelection();
    }
  });

  document.addEventListener('change', function (event) {
    var target = event.target;
    if (!target) return;
    if (target.matches && target.matches('[data-voice-lang]')) {
      stopAllPreviews();
      pending = nativeSelect()?.value || '';
      languageFilter = target.value || (detectedLang ? 'auto' : 'all');
      renderList();
      refreshSelection();
      updateModeButtons();
      return;
    }
    if (target.id !== 'reader-voice' && target.id !== 'voice-setting') return;
    syncTrigger();
    if (dialog && dialog.open) { updateOverview(); refreshSelection(); }
  });

  window.echoVoicePicker = {
    open: function (trigger) { open(trigger || document.querySelector('[data-voice-picker-open]')); },
    close: close,
    sync: syncTrigger
  };
})();
