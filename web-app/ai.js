/*
 * Echo Reader AI add-on.
 * Loads after app.js and connects three things to /api/ai.php:
 *   1. The human reading voice (Google Chirp 3 HD) with a device-voice fallback.
 *   2. The "Ask Echo" assistant panel.
 *   3. The admin-only "AI usage" panel, including the ledger of tokens and characters.
 * No key, cost or token number is ever shown to a normal user.
 */
(function () {
  'use strict';

  var CLOUD_PREFIX = 'cloud:';
  var VOICES = [
    ['en-US-Chirp3-HD-Charon', 'Charon · deep male'],
    ['en-US-Chirp3-HD-Puck', 'Puck · warm male'],
    ['en-US-Chirp3-HD-Keenan', 'Keenan · bright male'],
    ['en-US-Chirp3-HD-Kore', 'Kore · clear female'],
    ['en-US-Chirp3-HD-Leda', 'Leda · soft female'],
    ['en-US-Chirp3-HD-Aoede', 'Aoede · lively female'],
    ['en-US-Chirp3-HD-Zephyr', 'Zephyr · calm female']
  ];

  var activeAudio = null;
  var pendingSpeech = null;
  var keepAlive = null;
  var fallbackGeneration = -1;
  var cloudOffline = false;

  function cloudVoice() {
    if (!canUseGoogleVoice()) return '';
    try {
      if (typeof state !== 'undefined' && state && typeof state.voice === 'string' && state.voice.indexOf(CLOUD_PREFIX) === 0) {
        return state.voice.slice(CLOUD_PREFIX.length);
      }
    } catch (ignore) {}
    return '';
  }

  function stopAudio() {
    if (pendingSpeech) { pendingSpeech.abort(); pendingSpeech = null; }
    if (keepAlive) {
      clearInterval(keepAlive);
      keepAlive = null;
    }
    if (activeAudio) {
      var audio = activeAudio;
      activeAudio = null;
      try {
        audio.onended = null;
        audio.ontimeupdate = null;
        audio.onplaying = null;
        audio.onerror = null;
        audio.pause();
        audio.src = '';
      } catch (ignore) {}
    }
  }

  // The native Android bridge may not expose speechSynthesis. Its player still
  // needs direct control over cloud audio when the reader is closed or paused.
  window.echoCloudPlayback = {
    stop: stopAudio,
    pause: function () { if (!activeAudio) return false; try { activeAudio.pause(); } catch (ignore) {} return true; },
    resume: function () {
      if (!activeAudio) return false;
      var gen = playbackGeneration;
      try {
        var played = activeAudio.play();
        if (played && typeof played.catch === 'function') played.catch(function (error) { failToDevice(gen, voiceIndex, error); });
      } catch (error) { failToDevice(gen, voiceIndex, error); }
      return true;
    }
  };

  // The app pauses and cancels through speechSynthesis. Let those calls reach our audio too.
  (function patchSynth() {
    var synth = window.speechSynthesis;
    if (!synth) return;
    ['pause', 'resume', 'cancel'].forEach(function (name) {
      var original = typeof synth[name] === 'function' ? synth[name].bind(synth) : null;
      try {
        synth[name] = function () {
          if (name === 'pause' && activeAudio) {
            try { activeAudio.pause(); } catch (ignore) {}
          } else if (name === 'resume' && activeAudio) {
            try { activeAudio.play(); } catch (ignore) {}
          } else if (name === 'cancel') {
            stopAudio();
          }
          if (original) {
            try { original(); } catch (ignore) {}
          }
        };
      } catch (ignore) {}
    });
  })();

  function failToDevice(gen, index, error) {
    if (playbackGeneration !== gen) return;
    stopAudio();
    var code = error && error.code ? String(error.code) : '';
    if (code === 'premium_required' || code === 'setup' || code === 'disabled' || code === 'budget' || code === 'allowance') cloudOffline = true;
    if (fallbackGeneration !== gen) {
      fallbackGeneration = gen;
      if (typeof notify === 'function') notify('Using your device voice for this part.');
    }
    if (typeof window.speakVoiceAt === 'function') originalSpeak(index);
  }

  var originalSpeak = typeof window.speakVoiceAt === 'function' ? window.speakVoiceAt : null;

  function speakChunk(index, chunk, voice, gen) {
    var payload = { text: chunk, voice: voice, rate: Number(state.speed) || 1 };
    var request = new AbortController();
    pendingSpeech = request;
    voiceLastEvent = Date.now();
    var timeout = setTimeout(function () { request.abort(); }, 10000);
    fetch('/api/ai.php?action=tts', {
      signal: request.signal,
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (data) {
        if (!response.ok || !data || !data.audio) {
          var error = new Error((data && data.error) || 'The reading voice is unavailable.');
          error.code = data && data.code;
          throw error;
        }
        return data;
      });
    }).then(function (data) {
      if (playbackGeneration !== gen) return;
      if (pendingSpeech !== request) return;
      pendingSpeech = null;
      var audio;
      try {
        audio = new Audio('data:audio/mpeg;base64,' + data.audio);
      } catch (error) {
        failToDevice(gen, index, error);
        return;
      }
      activeAudio = audio;
      audio.onplaying = function () {
        if (activeAudio !== audio || playbackGeneration !== gen || playbackPaused) return;
        if (typeof beginNarrationChunk === 'function' && (!narrationTiming || narrationTiming.source !== 'cloud' || narrationTiming.index !== index || narrationTiming.generation !== gen)) beginNarrationChunk(index, 'cloud');
      };
      audio.ontimeupdate = function () {
        if (activeAudio !== audio || playbackGeneration !== gen || playbackPaused || !Number.isFinite(audio.duration) || audio.duration <= 0) return;
        if (typeof publishNarrationPosition === 'function') publishNarrationPosition((voiceStarts[index] || 0) + Math.floor(chunk.length * Math.min(1, audio.currentTime / audio.duration)), 'cloud-audio');
      };
      audio.onended = function () {
        if (activeAudio !== audio || playbackGeneration !== gen) return;
        if (!playbackPaused && typeof publishNarrationPosition === 'function') publishNarrationPosition((voiceStarts[index] || 0) + chunk.length, 'chunk-end');
        stopAudio();
        voiceLastEvent = Date.now();
        if (playbackGeneration !== gen || playbackPaused) return;
        window.speakVoiceAt(index + 1);
      };
      audio.onerror = function () { failToDevice(gen, index, new Error('audio')); };
      if (keepAlive) clearInterval(keepAlive);
      keepAlive = setInterval(function () { voiceLastEvent = Date.now(); }, 3000);
      voiceLastEvent = Date.now();
      voiceErrors = 0;
      if (playbackPaused) return;
      var played = audio.play();
      if (played && typeof played.catch === 'function') {
        played.catch(function (error) {
          if (activeAudio === audio) failToDevice(gen, index, error);
        });
      }
    }).catch(function (error) {
      if (pendingSpeech !== request) return;
      pendingSpeech = null;
      if (request.signal.aborted) cloudOffline = true;
      failToDevice(gen, index, error);
    }).finally(function () { clearTimeout(timeout); });
  }

  if (originalSpeak) {
    window.speakVoiceAt = function (index) {
      var voice = cloudVoice();
      if (!voice || cloudOffline || playbackGeneration === fallbackGeneration) {
        return originalSpeak(index);
      }
      var gen = playbackGeneration;
      if (index >= voiceQueue.length) {
        finishPlayback();
        return;
      }
      var chunk = voiceQueue[index] || '';
      if (!chunk.trim()) {
        window.speakVoiceAt(index + 1);
        return;
      }
      voiceIndex = index;
      speakChunk(index, chunk, voice, gen);
    };
  }

  // Add the natural voices to every voice picker the app renders.
  var originalVoiceOptions = typeof window.voiceOptions === 'function' ? window.voiceOptions : null;
  if (originalVoiceOptions) {
    window.voiceOptions = function () {
      var html = '<optgroup label="Device voices">' + originalVoiceOptions() + '</optgroup>';
      if (!canUseGoogleVoice()) return html;
      var chosen = cloudVoice();
      var options = VOICES.map(function (entry) {
        return '<option value="' + CLOUD_PREFIX + entry[0] + '">Echo Voice · ' + entry[1] + '</option>';
      }).join('');
      options = '<optgroup label="Google narration (Plus and Pro Plus)">' + options + '</optgroup>';
      if (!chosen) return html + options;
      var marked = options.replace('value="' + CLOUD_PREFIX + chosen + '"', 'value="' + CLOUD_PREFIX + chosen + '" selected');
      return html.replace(/ selected/g, '') + marked;
    };
  }

  document.addEventListener('change', function (event) {
    var target = event.target;
    if (!target || (target.id !== 'voice-setting' && target.id !== 'reader-voice')) return;
    var value = String(target.value || '');
    if (!canUseGoogleVoice() || value.indexOf(CLOUD_PREFIX) !== 0) return;
    fallbackGeneration = -1;
    cloudOffline = false;
    var match = VOICES.find(function (entry) { return CLOUD_PREFIX + entry[0] === value; });
    if (typeof notify === 'function') notify('Reading voice set to Echo Voice' + (match ? ' · ' + match[1] : '') + '.');
  });

  // ---------------------------------------------------------------------------
  // Styles
  // ---------------------------------------------------------------------------
  var style = document.createElement('style');
  style.textContent = [
    '.echo-ai-launch[hidden],.echo-ai-panel[hidden]{display:none!important}',
    '.echo-ai-launch .echo-ai-plan{padding:3px 6px;border:1px solid rgba(var(--reader-accent-rgb,224,36,232),.35);border-radius:6px;color:var(--reader-highlight,#e8bbff);font:600 9px/1.2 Sora,Inter,sans-serif}',
    '.echo-ai-launch{position:fixed;right:18px;bottom:calc(96px + env(safe-area-inset-bottom));z-index:60;display:flex;align-items:center;gap:8px;padding:12px 16px;border-radius:999px;border:1px solid #ffffff26;background:linear-gradient(135deg,#1a0630,#05030a);color:#fff;font:600 13px/1 Sora,Inter,sans-serif;letter-spacing:.02em;box-shadow:0 12px 34px #00000066;cursor:pointer}',
    '.echo-ai-launch:hover{border-color:#c000d8}',
    '.echo-ai-panel{position:fixed;right:18px;bottom:calc(150px + env(safe-area-inset-bottom));z-index:61;width:min(380px,92vw);max-height:min(64vh,560px);display:flex;flex-direction:column;border-radius:20px;border:1px solid #ffffff1f;background:#08060d;color:#f4f1ff;box-shadow:0 24px 60px #00000099;overflow:hidden}',
    '.echo-ai-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 16px;border-bottom:1px solid #ffffff14}',
    '.echo-ai-head b{font:600 14px/1.2 Sora,Inter,sans-serif}',
    '.echo-ai-head small{display:block;color:#b9b3cc;font-size:11px;margin-top:4px}',
    '.echo-ai-close{background:none;border:0;color:#b9b3cc;font-size:20px;line-height:1;cursor:pointer}',
    '.echo-ai-log{flex:1;overflow:auto;padding:14px 16px;display:flex;flex-direction:column;gap:10px;font-size:13px;line-height:1.5}',
    '.echo-ai-msg{max-width:86%;padding:10px 12px;border-radius:14px;white-space:pre-wrap}',
    '.echo-ai-user{align-self:flex-end;background:#2a1044;border:1px solid #ffffff1a}',
    '.echo-ai-bot{align-self:flex-start;background:#12101b;border:1px solid #ffffff14;color:#ece8ff}',
    '.echo-ai-hint{color:#8f89a3;font-size:12px}',
    '.echo-ai-form{display:flex;gap:8px;padding:12px;border-top:1px solid #ffffff14}',
    '.echo-ai-form input{flex:1;min-width:0;padding:10px 12px;border-radius:12px;border:1px solid #ffffff26;background:#0d0b14;color:#fff;font-size:13px}',
    '.echo-ai-form button{padding:10px 14px;border-radius:12px;border:0;background:linear-gradient(135deg,#9900FF,#FF00D9);color:#fff;font:600 12px/1 Sora,Inter,sans-serif;cursor:pointer}',
    '.echo-ai-form button[disabled]{opacity:.55;cursor:progress}',
    '.echo-ai-dialog{width:min(940px,95vw);max-height:90vh;border-radius:20px;border:1px solid #ffffff1f;background:#08060d;color:#f4f1ff;padding:0}',
    '.echo-ai-dialog::backdrop{background:#000000b3}',
    '.echo-ai-body{padding:20px 22px;overflow:auto;max-height:90vh}',
    '.echo-ai-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin:14px 0 18px}',
    '.echo-ai-kpi{border:1px solid #ffffff14;border-radius:14px;padding:12px 14px;background:#0d0b14}',
    '.echo-ai-kpi span{display:block;font-size:10px;letter-spacing:.12em;color:#a49db8;margin-bottom:6px}',
    '.echo-ai-kpi strong{font:600 20px/1 Sora,Inter,sans-serif}',
    '.echo-ai-bar{height:8px;border-radius:99px;background:#ffffff1a;overflow:hidden;margin:8px 0 4px}',
    '.echo-ai-bar i{display:block;height:100%;background:linear-gradient(90deg,#9900FF,#FF00D9)}',
    '.echo-ai-table{width:100%;border-collapse:collapse;font-size:12px}',
    '.echo-ai-table th{text-align:left;color:#a49db8;font-weight:500;padding:6px 8px;border-bottom:1px solid #ffffff14}',
    '.echo-ai-table td{padding:6px 8px;border-bottom:1px solid #ffffff0f}',
    '.echo-ai-table button{background:none;border:1px solid #ffffff26;color:#e6e0ff;border-radius:8px;padding:4px 8px;font-size:11px;cursor:pointer}',
    '.echo-ai-section{margin-top:22px}',
    '.echo-ai-section h3{font:600 15px/1.3 Sora,Inter,sans-serif;margin:0 0 10px}',
    '.echo-ai-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px}',
    '.echo-ai-grid label{display:flex;flex-direction:column;gap:6px;font-size:11px;color:#a49db8}',
    '.echo-ai-grid input,.echo-ai-grid select{padding:9px 10px;border-radius:10px;border:1px solid #ffffff26;background:#0d0b14;color:#fff;font-size:12px}',
    '.echo-ai-actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:14px}',
    '.echo-ai-actions .btn{text-decoration:none}',
    '.echo-ai-note{color:#a49db8;font-size:12px;margin-top:8px}'
  ].join('\n');
  document.head.appendChild(style);

  function esc(value) {
    return typeof window.esc === 'function'
      ? window.esc(value)
      : String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
      });
  }

  function money(value) {
    var n = Number(value) || 0;
    return '$' + (n < 0.01 && n > 0 ? n.toFixed(4) : n.toFixed(2));
  }

  function count(value) {
    return (Number(value) || 0).toLocaleString('en-US');
  }

  // ---------------------------------------------------------------------------
  // Ask Echo assistant
  // ---------------------------------------------------------------------------
  var assistant = { history: [], busy: false, panel: null, log: null, input: null, send: null, launch: null, owner: null, access: false, requestVersion: 0, controller: null };

  function assistantUser() {
    return typeof currentUser === 'object' && currentUser ? currentUser : null;
  }
  function assistantOwner() {
    var user = assistantUser();
    return user && user.id != null ? String(user.id) : null;
  }
  function assistantAllowed() {
    var user = assistantUser();
    var shell = document.querySelector('.app-shell');
    var auth = document.querySelector('#auth-view');
    return Boolean(user && user.id != null && user.echo_pro_plus === true && shell && !shell.hidden && auth && auth.hidden);
  }
  function clearAssistantConversation() {
    assistant.requestVersion++;
    if (assistant.controller) { try { assistant.controller.abort(); } catch (ignore) {} }
    assistant.controller = null;
    assistant.history = [];
    assistant.busy = false;
    if (assistant.input) assistant.input.value = '';
    if (assistant.send) assistant.send.disabled = true;
    if (assistant.log) {
      var hint = document.createElement('div');
      hint.className = 'echo-ai-hint';
      hint.textContent = 'Ask for a chapter recap, a word meaning, or help choosing what to read next.';
      assistant.log.replaceChildren(hint);
    }
  }
  function syncAssistantAccess() {
    var owner = assistantOwner();
    var allowed = assistantAllowed();
    if (owner !== assistant.owner || (assistant.access && !allowed)) {
      clearAssistantConversation();
      if (assistant.panel) assistant.panel.hidden = true;
    }
    assistant.owner = owner;
    assistant.access = allowed;
    if (assistant.launch) {
      assistant.launch.hidden = !allowed;
      assistant.launch.disabled = !allowed;
      assistant.launch.setAttribute('aria-expanded', String(Boolean(allowed && assistant.panel && !assistant.panel.hidden)));
    }
    if (assistant.panel) {
      if (!allowed) assistant.panel.hidden = true;
      if ('inert' in assistant.panel) assistant.panel.inert = !allowed;
    }
    if (assistant.send) assistant.send.disabled = !allowed || assistant.busy;
    return allowed;
  }
  window.syncEchoAssistantAccess = syncAssistantAccess;

  function assistantOpen() {
    if (!syncAssistantAccess() || !assistant.panel) return;
    assistant.panel.hidden = false;
    assistant.launch.setAttribute('aria-expanded', 'true');
    var owner = assistant.owner;
    if (assistant.input) setTimeout(function () {
      if (owner === assistantOwner() && assistantAllowed() && !assistant.panel.hidden) assistant.input.focus();
    }, 40);
  }
  function assistantClose() {
    if (assistant.panel) assistant.panel.hidden = true;
    if (assistant.launch) {
      assistant.launch.setAttribute('aria-expanded', 'false');
      if (assistantAllowed() && !assistant.launch.hidden) assistant.launch.focus({ preventScroll: true });
    }
  }
  function assistantBubble(role, text) {
    if (!assistant.log) return;
    var node = document.createElement('div');
    node.className = 'echo-ai-msg ' + (role === 'user' ? 'echo-ai-user' : 'echo-ai-bot');
    node.textContent = text;
    assistant.log.appendChild(node);
    assistant.log.scrollTop = assistant.log.scrollHeight;
    return node;
  }
  function assistantRequestCurrent(owner, version) {
    return version === assistant.requestVersion && owner === assistant.owner && owner === assistantOwner() && assistantAllowed();
  }
  function assistantSend() {
    if (!syncAssistantAccess() || !assistant.input || assistant.busy) return;
    var text = assistant.input.value.trim();
    if (!text) return;
    assistant.input.value = '';
    assistantBubble('user', text);
    var thinking = assistantBubble('bot', 'Thinking\u2026');
    var owner = assistant.owner;
    var version = ++assistant.requestVersion;
    assistant.controller = typeof AbortController === 'function' ? new AbortController() : null;
    assistant.busy = true;
    if (assistant.send) assistant.send.disabled = true;
    var book = null;
    try {
      var current = state.books.find(function (item) { return item.id === state.player; });
      book = current ? current.title : '';
    } catch (ignore) {}
    var options = {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: text, history: assistant.history.slice(-6), book: book || '' })
    };
    if (assistant.controller) options.signal = assistant.controller.signal;
    return fetch('/api/ai.php?action=chat', options).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (data) {
        if (!assistantRequestCurrent(owner, version)) { syncAssistantAccess(); return null; }
        if (!response.ok) {
          if (data && data.code === 'pro_plus_required') {
            // A server denial takes precedence over an older account snapshot.
            assistantUser().echo_pro_plus = false;
            syncAssistantAccess();
          }
          throw new Error(data.error || 'The assistant is not available right now.');
        }
        return data;
      });
    }).then(function (data) {
      if (!data || !assistantRequestCurrent(owner, version)) return;
      var answer = String(data.answer || '').trim() || 'I could not find an answer for that.';
      if (thinking) thinking.textContent = answer;
      assistant.history.push({ role: 'user', content: text }, { role: 'assistant', content: answer });
      if (assistant.history.length > 16) assistant.history = assistant.history.slice(-16);
      if (assistant.log) assistant.log.scrollTop = assistant.log.scrollHeight;
    }).catch(function (error) {
      if (!assistantRequestCurrent(owner, version)) { syncAssistantAccess(); return; }
      if (thinking && (!error || error.name !== 'AbortError')) thinking.textContent = error && error.message ? error.message : 'The assistant is not available right now.';
    }).then(function () {
      if (version !== assistant.requestVersion || owner !== assistant.owner) return;
      assistant.busy = false;
      assistant.controller = null;
      if (assistant.send) assistant.send.disabled = !assistantAllowed();
    });
  }

  function buildAssistant() {
    var launch = document.createElement('button');
    launch.type = 'button';
    launch.className = 'echo-ai-launch';
    launch.hidden = true;
    launch.disabled = true;
    launch.setAttribute('aria-label', 'Ask Echo - EchoReader Pro Plus');
    launch.setAttribute('aria-controls', 'echo-assistant-panel');
    launch.setAttribute('aria-expanded', 'false');
    launch.title = 'Ask Echo - included with EchoReader Pro Plus';
    launch.innerHTML = '<span aria-hidden="true">&#10022;</span><span>Ask Echo</span><small class="echo-ai-plan">Pro Plus</small>';
    launch.addEventListener('click', function () {
      if (!assistant.panel) return;
      if (assistant.panel.hidden) assistantOpen(); else assistantClose();
    });

    var panel = document.createElement('section');
    panel.className = 'echo-ai-panel';
    panel.id = 'echo-assistant-panel';
    panel.hidden = true;
    panel.setAttribute('aria-label', 'Ask Echo - EchoReader Pro Plus assistant');
    panel.innerHTML = '<div class="echo-ai-head"><div><b>Ask Echo</b><small>EchoReader Pro Plus &middot; Your reading assistant</small></div><button type="button" class="echo-ai-close" aria-label="Close assistant">&times;</button></div>'
      + '<div class="echo-ai-log"><div class="echo-ai-hint">Ask for a chapter recap, a word meaning, or help choosing what to read next.</div></div>'
      + '<form class="echo-ai-form"><input type="text" maxlength="1500" placeholder="Ask about your book&#8230;" aria-label="Your question"><button type="submit">Send</button></form>';
    panel.querySelector('.echo-ai-close').addEventListener('click', assistantClose);
    assistant.launch = launch;
    assistant.panel = panel;
    assistant.log = panel.querySelector('.echo-ai-log');
    assistant.input = panel.querySelector('input');
    assistant.send = panel.querySelector('button[type="submit"]');
    panel.querySelector('form').addEventListener('submit', function (event) {
      event.preventDefault();
      assistantSend();
    });
    document.body.appendChild(launch);
    document.body.appendChild(panel);
    syncAssistantAccess();
    if (typeof MutationObserver === 'function') {
      var observer = new MutationObserver(syncAssistantAccess);
      ['.app-shell', '#auth-view'].forEach(function (selector) {
        var element = document.querySelector(selector);
        if (element) observer.observe(element, { attributes: true, attributeFilter: ['hidden'] });
      });
    }
    window.addEventListener('hashchange', syncAssistantAccess);
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && assistant.panel && !assistant.panel.hidden && !document.querySelector('dialog[open]')) {
        event.preventDefault();
        event.stopPropagation();
        assistantClose();
      }
    }, true);
  }

  // ---------------------------------------------------------------------------
  // Admin: AI usage ledger
  // ---------------------------------------------------------------------------
  function adminDialog() {
    var dialog = document.querySelector('#ai-usage-dialog');
    if (dialog) return dialog;
    dialog = document.createElement('dialog');
    dialog.id = 'ai-usage-dialog';
    dialog.className = 'echo-ai-dialog';
    dialog.innerHTML = '<div class="echo-ai-body" id="ai-usage-body"></div>';
    dialog.addEventListener('click', function (event) {
      if (event.target === dialog) dialog.close();
    });
    document.body.appendChild(dialog);
    return dialog;
  }

  function renderAiUsage(data) {
    var body = document.querySelector('#ai-usage-body');
    if (!body) return;
    var use = { tts: { characters: 0, cost: 0, requests: 0, errors: 0, avg_ms: 0, input_tokens: 0, output_tokens: 0 }, chat: { characters: 0, cost: 0, requests: 0, errors: 0, avg_ms: 0, input_tokens: 0, output_tokens: 0 } };
    (data.month || []).forEach(function (row) {
      var key = row.service === 'tts' ? 'tts' : 'chat';
      use[key].characters += Number(row.characters) || 0;
      use[key].cost += Number(row.cost) || 0;
      use[key].requests += Number(row.requests) || 0;
      use[key].errors += Number(row.errors) || 0;
      use[key].input_tokens += Number(row.input_tokens) || 0;
      use[key].output_tokens += Number(row.output_tokens) || 0;
      use[key].avg_ms = Math.max(use[key].avg_ms, Number(row.avg_ms) || 0);
    });
    var spend = Number(data.spend) || 0;
    var budget = Number(data.budget) || 0;
    var percent = budget > 0 ? Math.min(100, spend / budget * 100) : 0;
    var today = new Date().toISOString().slice(0, 10);
    var days = {};
    (data.daily || []).forEach(function (row) {
      var key = String(row.day).slice(0, 10);
      if (!days[key]) days[key] = { tts: 0, chat: 0, cost: 0, requests: 0 };
      if (row.service === 'tts') days[key].tts += Number(row.characters) || 0;
      else days[key].chat += Number(row.tokens) || 0;
      days[key].cost += Number(row.cost) || 0;
      days[key].requests += Number(row.requests) || 0;
    });
    var dayRows = Object.keys(days).sort().reverse().slice(0, 30).map(function (key) {
      var row = days[key];
      return '<tr><td>' + esc(key) + '</td><td>' + count(row.requests) + '</td><td>' + count(row.tts) + '</td><td>' + count(row.chat) + '</td><td>' + money(row.cost) + '</td></tr>';
    }).join('');
    var userRows = (data.users || []).map(function (row) {
      return '<tr><td>' + esc(row.name || 'Reader') + '<br><small>' + esc(row.email || '') + '</small></td><td>' + count(row.characters) + '</td><td>' + count(row.all_characters) + '</td><td>' + count(row.tokens) + ' / ' + count(row.all_tokens) + '</td><td>' + money(row.cost) + '</td><td>' + esc(String(row.last_used || '').slice(0, 16)) + '</td><td><button type="button" data-ai-open-user="' + Number(row.id) + '">Open</button></td></tr>';
    }).join('') || '<tr><td colspan="7">No AI use recorded this month.</td></tr>';
    var settings = data.settings || {};
    var voiceOptions = VOICES.map(function (entry) {
      return '<option value="' + entry[0] + '"' + (settings.tts_voice === entry[0] ? ' selected' : '') + '>' + entry[0] + ' · ' + entry[1] + '</option>';
    }).join('');
    if (settings.tts_voice && !VOICES.some(function (entry) { return entry[0] === settings.tts_voice; })) {
      voiceOptions = '<option value="' + esc(settings.tts_voice) + '" selected>' + esc(settings.tts_voice) + '</option>' + voiceOptions;
    }
    var keys = data.tariff || {};
    body.innerHTML = ''
      + '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap">'
      + '<div><span style="font-size:10px;letter-spacing:.14em;color:#a49db8">PRIVATE OPERATIONS</span><h2 style="margin:6px 0 4px;font:600 21px/1.2 Sora,Inter,sans-serif">AI usage</h2>'
      + '<p style="margin:0;color:#b9b3cc;font-size:12px">Characters, tokens and cost per user. Only administrators can see this page.</p></div>'
      + '<button type="button" class="btn small" id="ai-usage-close">Close</button></div>'
      + '<div class="echo-ai-kpis">'
      + '<article class="echo-ai-kpi"><span>SPEND THIS MONTH</span><strong>' + money(spend) + '</strong><div class="echo-ai-bar"><i style="width:' + percent.toFixed(1) + '%"></i></div><small style="color:#a49db8;font-size:11px">of ' + (budget > 0 ? money(budget) + ' budget' : 'no budget set') + '</small></article>'
      + '<article class="echo-ai-kpi"><span>VOICE CHARACTERS</span><strong>' + count(use.tts.characters) + '</strong><small style="color:#a49db8;font-size:11px">' + count(use.tts.requests) + ' passages · ' + money(use.tts.cost) + '</small></article>'
      + '<article class="echo-ai-kpi"><span>ASSISTANT TOKENS</span><strong>' + count(use.chat.input_tokens + use.chat.output_tokens) + '</strong><small style="color:#a49db8;font-size:11px">' + count(use.chat.input_tokens) + ' in · ' + count(use.chat.output_tokens) + ' out · ' + money(use.chat.cost) + '</small></article>'
      + '<article class="echo-ai-kpi"><span>REQUESTS</span><strong>' + count((Number(data.channel && data.channel.requests)) || 0) + '</strong><small style="color:#a49db8;font-size:11px">' + count(Number(data.channel && data.channel.errors) || 0) + ' errors · ' + count(Number(data.channel && data.channel.blocked) || 0) + ' stopped by limits</small></article>'
      + '<article class="echo-ai-kpi"><span>VOICE CACHE</span><strong>' + count(Number(data.cache && data.cache.files) || 0) + '</strong><small style="color:#a49db8;font-size:11px">files · ' + count(Number(data.cache && data.cache.hits) || 0) + ' free replays</small></article>'
      + '</div>'
      + '<div class="echo-ai-section"><h3>Per user</h3>'
      + '<table class="echo-ai-table"><thead><tr><th>Reader</th><th>Characters this month</th><th>Characters all time</th><th>Tokens this month / all time</th><th>Cost this month</th><th>Last used</th><th></th></tr></thead><tbody>' + userRows + '</tbody></table>'
      + '<div class="echo-ai-actions"><a class="btn small" href="/api/admin_features.php?action=ai_usage_export">Download CSV</a>'
      + '<button type="button" class="btn small" id="ai-usage-refresh">Refresh</button>'
      + '<button type="button" class="btn small" id="ai-voice-check">Check voice key</button></div></div>'
      + '<div class="echo-ai-section"><h3>Last 30 days</h3>'
      + '<table class="echo-ai-table"><thead><tr><th>Day (UTC)</th><th>Requests</th><th>Characters</th><th>Tokens</th><th>Cost</th></tr></thead><tbody>' + (dayRows || '<tr><td colspan="5">Nothing recorded yet.</td></tr>') + '</tbody></table></div>'
      + '<div class="echo-ai-section"><h3>Settings</h3><form id="ai-settings-form" class="echo-ai-grid">'
      + '<label>Natural voice<input type="checkbox" name="tts_enabled"' + (String(settings.tts_enabled) === '1' ? ' checked' : '') + '></label>'
      + '<label>Assistant<input type="checkbox" name="chat_enabled"' + (String(settings.chat_enabled) === '1' ? ' checked' : '') + '></label>'
      + '<label>Monthly budget (USD)<input type="number" name="monthly_budget_usd" min="0" max="1000" step="0.5" value="' + esc(settings.monthly_budget_usd || '5') + '"></label>'
      + '<label>Characters per user per day<input type="number" name="tts_daily_chars" min="0" max="1000000" step="500" value="' + esc(settings.tts_daily_chars || '8000') + '"></label>'
      + '<label>Assistant tokens per user per day<input type="number" name="chat_daily_tokens" min="0" max="10000000" step="1000" value="' + esc(settings.chat_daily_tokens || '40000') + '"></label>'
      + '<label>Google voice<select name="tts_voice">' + voiceOptions + '</select></label>'
      + '<label>Assistant model<input type="text" name="chat_model" value="' + esc(settings.chat_model || '') + '"></label>'
      + '<label>Voice rate per 1M characters (USD)<input type="number" name="tts_rate_per_million" min="0" max="1000" step="0.5" value="' + esc(settings.tts_rate_per_million || '30') + '"></label>'
      + '</form><div class="echo-ai-actions"><button type="button" class="btn small" id="ai-settings-save">Save settings</button></div>'
      + '<p class="echo-ai-note">Keys: Google key file ' + (keys.google_key ? 'found' : 'missing') + ' · OpenRouter key ' + (keys.openrouter_key ? 'found' : 'missing') + '. Costs are our own records; check the provider dashboard as a second look.</p></div>';

    body.querySelector('#ai-usage-close').addEventListener('click', function () { adminDialog().close(); });
    var refresh = body.querySelector('#ai-usage-refresh');
    if (refresh) refresh.addEventListener('click', function () { loadAiUsage(data); });
    var check = body.querySelector('#ai-voice-check');
    if (check) check.addEventListener('click', function () {
      var voice = voiceForAdmin();
      check.disabled = true;
      fetch('/api/ai.php?action=tts_test', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ voice: voice })
      }).then(function (response) {
        return response.json().catch(function () { return {}; }).then(function (result) {
          if (!response.ok) throw new Error(result.error || 'The voice test failed.');
          return result;
        });
      }).then(function (result) {
        if (result.audio) {
          var audio = new Audio('data:audio/mpeg;base64,' + result.audio);
          audio.play();
          notify('Playing ' + voice + '.');
        } else {
          notify(result.message || 'Voice key is in place.');
        }
      }).catch(function (error) {
        notify(error.message);
      }).then(function () { check.disabled = false; });
    });
    var save = body.querySelector('#ai-settings-save');
    if (save) save.addEventListener('click', function () {
      var form = body.querySelector('#ai-settings-form');
      var payload = {
        tts_enabled: form.tts_enabled.checked,
        chat_enabled: form.chat_enabled.checked,
        monthly_budget_usd: form.monthly_budget_usd.value,
        tts_daily_chars: form.tts_daily_chars.value,
        chat_daily_tokens: form.chat_daily_tokens.value,
        tts_voice: form.tts_voice.value,
        chat_model: form.chat_model.value
      };
      var verified = typeof adminStepUp === 'function' ? adminStepUp() : Promise.resolve(true);
      Promise.resolve(verified).then(function (allowed) {
        if (allowed === false) return;
        return featureRequest('ai_settings_save', { method: 'POST', body: JSON.stringify(payload) })
          .then(function () { notify('AI settings saved.'); loadAiUsage(data); })
          .catch(function (error) { notify(error.message); });
      });
    });
    body.querySelectorAll('[data-ai-open-user]').forEach(function (button) {
      button.addEventListener('click', function () {
        var id = button.getAttribute('data-ai-open-user');
        var search = document.querySelector('#admin-search');
        adminDialog().close();
        if (search && typeof loadAdminDashboard === 'function') {
          search.value = id;
          search.dispatchEvent(new Event('input', { bubbles: true }));
          loadAdminDashboard(1);
        }
      });
    });
  }

  function voiceForAdmin() {
    var form = document.querySelector('#ai-settings-form');
    return form && form.tts_voice ? form.tts_voice.value : '';
  }

  function loadAiUsage(previous) {
    var dialog = adminDialog();
    var body = document.querySelector('#ai-usage-body');
    if (body && !previous) body.innerHTML = '<p class="echo-ai-note">Loading AI usage…</p>';
    if (!dialog.open) dialog.showModal();
    return featureRequest('ai_usage').then(renderAiUsage).catch(function (error) {
      if (body) body.innerHTML = '<p class="echo-ai-note">' + esc(error.message) + '</p><div class="echo-ai-actions"><button type="button" class="btn small" id="ai-usage-close">Close</button></div>';
      var close = body && body.querySelector('#ai-usage-close');
      if (close) close.addEventListener('click', function () { dialog.close(); });
    });
  }

  function addAdminButton() {
    var sidebar = document.querySelector('.admin-sidebar');
    if (!sidebar || sidebar.querySelector('[data-ai-usage-open]')) return;
    if (typeof adminCan === 'function' && !adminCan('ai.usage')) return;
    var anchor = sidebar.querySelector('a[href="#you"]');
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'admin-nav';
    button.setAttribute('data-ai-usage-open', '1');
    button.innerHTML = '◆ <span>AI usage</span>';
    button.addEventListener('click', function () { loadAiUsage(); });
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(button, anchor);
    else sidebar.appendChild(button);
  }

  function watchAdmin() {
    addAdminButton();
    if (typeof MutationObserver !== 'function') return;
    new MutationObserver(function () { addAdminButton(); }).observe(document.body, { childList: true, subtree: true });
  }

  buildAssistant();
  watchAdmin();
})();
