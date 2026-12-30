/* Progressive offline audiobook storage for Kokoro narration.
 * Audio is generated chunk by chunk around the reading position, compressed and
 * kept in Cache Storage. Books, bookmarks and reading progress are never changed here. */
(function () {
  'use strict';

  // Fail closed if a browser still has an older, shared-cache engine.
  if (!window.echoKokoro?.ownerId || !window.echoKokoro?.verifiedClip) return;
  var JOB_KEY = 'echoreader-audiobook-job-v2-';
  function ownerId() { return window.echoKokoro.ownerId(); }
  var owner = ownerId();
    function syncOwner() {
    if (owner === ownerId()) return;
    owner = ownerId();
    jobToken++;
    statsSerial++;
    offlineScanSerial++;
    offlineMap.clear();
    offlineMapOwner = '';
    activeJob = panelStats = dialogBookId = null;
    planFallback.clear();
    closeStorage();
    updateIndicator();
    applyOfflineBadges();
  }
  var MODEL_KEY = 'echoreader-kokoro-model-bytes-v1';
  var planCache = typeof WeakMap === 'function' ? new WeakMap() : null;
  var planFallback = new Map();

  var dialog = null;
  var dialogBookId = null;
  var opener = null;
  var panelStats = null;
  var panelDevice = null;
  var statsSerial = 0;
  var renderTimer = null;
  var statsTimer = null, statsPending = false;
  var activeJob = null;
  var jobToken = 0;
  var mounted = false;

  function app() { return typeof state === 'object' && state ? state : null; }
  function bookById(id) {
    var value = app();
    return value && Array.isArray(value.books) ? value.books.find(function (book) { return book && book.id === id; }) : null;
  }
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  function icon(name, size) { return typeof uiIcon === 'function' ? uiIcon(name, size || 16) : ''; }
  function sleep(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }
  function announce(text) {
    if (typeof window.recordReaderNotification === 'function') { try { window.recordReaderNotification(text); } catch (ignore) {} }
    if (typeof playUiSound === 'function') { try { playUiSound('notification'); } catch (ignore) {} }
    var toast = document.querySelector('#toast');
    if (!toast) return;
    toast.textContent = text;
    toast.classList.add('show');
    clearTimeout(announce.timer);
    announce.timer = setTimeout(function () { toast.classList.remove('show'); }, 2600);
  }

  function textFor(book) {
    if (typeof playbackText === 'function') { try { return playbackText(book); } catch (ignore) {} }
    return String(book && book.text || (book ? book.title + ' by ' + book.author + '. ' + book.description : '')).replace(/\r\n?/g, '\n').trim();
  }
  function wordCount(text) { return String(text || '').trim().split(/\s+/).filter(Boolean).length; }
  function durationFor(text) { return wordCount(text) / 2.5; }
  function formatDuration(seconds) {
    var total = Math.max(0, Math.round(Number(seconds) || 0));
    var hours = Math.floor(total / 3600), minutes = Math.round((total % 3600) / 60);
    if (minutes === 60) { hours++; minutes = 0; }
    if (hours > 0) return hours + 'h' + (minutes ? ' ' + minutes + 'm' : '');
    if (total >= 60) return Math.max(1, Math.round(total / 60)) + 'm';
    return Math.max(0, total) + 's';
  }
  function formatBytes(bytes) {
    var value = Math.max(0, Number(bytes) || 0);
    if (value >= 1000000000) return (value / 1000000000).toFixed(1).replace(/\.0$/, '') + ' GB';
    var mb = value / 1000000;
    if (mb >= 1 || value === 0) return mb.toFixed(1).replace(/\.0$/, '') + ' MB';
    return Math.max(0, Math.round(value / 1000)) + ' KB';
  }
  function formatKbps(kbps) {
    var value = Number(kbps) || 64;
    return value === 32 ? 'Compact · 32 kbps' : value === 96 ? 'High · 96 kbps' : 'Default · 64 kbps';
  }
  function voiceNameFor(voiceId) {
    if (!voiceId || !/^kokoro:/.test(String(voiceId))) return 'Device voice';
    var local = window.echoKokoro?.languageInfo?.(voiceId);
    if (local) return local[2];
    return String(voiceId).slice(7).replace(/^[ab][fm]_/, '').replace(/^./, function (ch) { return ch.toUpperCase(); });
  }
  function voiceAccentFor(voiceId) {
    if (!voiceId || !/^kokoro:/.test(String(voiceId))) return 'Device';
    var local = window.echoKokoro?.languageInfo?.(voiceId);
    if (local) return local[1];
    return /^kokoro:b/.test(String(voiceId)) ? 'UK English' : 'US English';
  }

  // ---- Chapter plan -------------------------------------------------------
  function chapterRanges(text, book) {
    var starts = [];
    var heading = /^(?:chapter|part|book|section|prologue|epilogue|transmission)\b[^\n]{0,80}$/gim;
    var match;
    while ((match = heading.exec(text))) {
      if (match.index === 0 || text.charAt(match.index - 1) === '\n') {
        starts.push({ index: match.index, title: match[0].replace(/\s+/g, ' ').trim() });
      }
    }
    if (starts.length) {
      var ranges = [];
      if (starts[0].index > 0 && text.slice(0, starts[0].index).trim()) {
        ranges.push({ start: 0, end: starts[0].index, title: 'Opening' });
      }
      starts.forEach(function (entry, i) {
        ranges.push({
          start: entry.index,
          end: i + 1 < starts.length ? starts[i + 1].index : text.length,
          title: entry.title
        });
      });
      return ranges;
    }
    var blocks = [];
    var separator = /\n\s*\n/g, cursor = 0, found;
    while ((found = separator.exec(text))) {
      blocks.push({ start: cursor, end: found.index + found[0].length });
      cursor = found.index + found[0].length;
    }
    if (cursor < text.length) blocks.push({ start: cursor, end: text.length });
    var want = Math.max(0, Number(book && book.chapters) || 0);
    if (want > 1 && blocks.length > 1) {
      var count = Math.min(want, blocks.length);
      var out = [];
      for (var i = 0; i < count; i++) {
        var first = Math.floor(i * blocks.length / count);
        var next = Math.floor((i + 1) * blocks.length / count);
        var start = blocks[first].start;
        var end = i === count - 1 ? text.length : blocks[next].start;
        var firstLine = text.slice(start, blocks[first].end).split('\n')[0].replace(/\s+/g, ' ').trim();
        var title = firstLine && firstLine.length <= 70 && !/[.!?…]$/.test(firstLine) ? firstLine : 'Part ' + (i + 1);
        out.push({ start: start, end: end, title: title });
      }
      return out;
    }
    return [{ start: 0, end: text.length, title: 'Full book' }];
  }

  function fallbackChunks(text) {
    var chunks = [], start = 0;
    while (start < text.length) {
      var end = Math.min(text.length, start + 300);
      if (end < text.length) {
        var cut = Math.max(text.lastIndexOf('. ', end), text.lastIndexOf('\n', end));
        if (cut > start + 60) end = cut + 1;
      }
      chunks.push(text.slice(start, end));
      start = end;
    }
    return chunks.length ? chunks : [''];
  }

  function buildPlan(book) {
    if (!book) return null;
    if (planCache && planCache.has(book)) return planCache.get(book);
    if (planFallback.has(book.id)) {
      var old = planFallback.get(book.id);
      if (old.text === textFor(book)) return old.plan;
    }
    var text = textFor(book);
    var chunks = typeof speechChunks === 'function' ? speechChunks(text, true) : fallbackChunks(text);
    if (!chunks.length) chunks = [''];
    var starts = [], cursor = 0;
    chunks.forEach(function (chunk) { starts.push(cursor); cursor += chunk.length; });
    var chapters = chapterRanges(text, book).map(function (range, index) {
      return { index: index, title: range.title, start: range.start, end: range.end, chunkIndexes: [], done: 0, bytes: 0 };
    });
    var chapterOfChunk = new Array(chunks.length);
    var chapterIndex = 0;
    for (var i = 0; i < chunks.length; i++) {
      var at = starts[i];
      while (chapterIndex < chapters.length - 1 && at >= chapters[chapterIndex].end) chapterIndex++;
      if (!chapters[chapterIndex]) break;
      chapters[chapterIndex].chunkIndexes.push(i);
      chapterOfChunk[i] = chapterIndex;
    }
    chapters = chapters.filter(function (chapter) { return chapter.chunkIndexes.length; });
    chapters.forEach(function (chapter, index) {
      chapter.index = index;
      chapter.chunkIndexes.forEach(function (chunkIndex) { chapterOfChunk[chunkIndex] = index; });
    });
    var plan = {
      bookId: book.id, text: text, chunks: chunks, starts: starts,
      chapters: chapters, chapterOfChunk: chapterOfChunk,
      durationSeconds: durationFor(text), totalChars: text.length || 1
    };
    if (planCache) planCache.set(book, plan); else planFallback.set(book.id, { text: text, plan: plan });
    if (planFallback.size > 20) planFallback.clear();
    return plan;
  }

  function voiceInfo() {
    var value = app();
    var voice = value && typeof value.voice === 'string' ? value.voice : '';
    var kokoro = /^kokoro:/.test(voice);
    var name = '';
    if (kokoro && window.echoKokoro && typeof window.echoKokoro.selected === 'function') name = window.echoKokoro.selected();
    if (kokoro && !name) name = voice.slice(7).replace(/^[ab][fm]_/, '').replace(/^./, function (ch) { return ch.toUpperCase(); });
    return {
      voice: kokoro ? voice : '', kokoro: kokoro, name: name || 'Device voice',
      speed: Math.max(0.1, Number(value && value.speed) || 1)
    };
  }

  function keysForPlan(plan, voice, speed, quality) {
    if (!window.echoKokoro || typeof window.echoKokoro.keyFor !== 'function') return null;
    return plan.chunks.map(function (chunk, i) { return window.echoKokoro.keyFor(plan.bookId, voice, speed, chunk, plan.starts[i], quality); });
  }

  // ---- Cache Storage access ----------------------------------------------
  function openCache() {
    if (!window.caches || typeof window.caches.open !== 'function') return Promise.resolve(null);
    return window.caches.open(window.echoKokoro.cacheName(ownerId())).catch(function () { return null; });
  }
  function requestUrl(request) { return typeof request === 'string' ? request : request && request.url || ''; }
  async function readCacheInfo(cache, verifyKeys) {
    if (!cache) return [];
    var requests = await cache.keys();
    var entries = [];
    for (var i = 0; i < requests.length; i++) {
      var request = requests[i];
      var response = await cache.match(request);
      if (!response) continue;
      var headers = response.headers;
      var bytes = Number(headers.get('X-Echo-Bytes')) || Number(headers.get('Content-Length')) || 0;
      entries.push({
        verified: Boolean(verifyKeys && verifyKeys.has(requestUrl(request)) && await window.echoKokoro.verifiedClip(cache, request, response)),
        url: requestUrl(request), request: request, bytes: bytes,
        bookId: headers.get('X-Echo-Book') || '', voice: headers.get('X-Echo-Voice') || '',
        speed: Number(headers.get('X-Echo-Speed')) || 0, kbps: Number(headers.get('X-Echo-Kbps')) || 0,
        duration: Number(headers.get('X-Echo-Duration')) || 0,
        chapter: headers.get('X-Echo-Chapter'), chunk: headers.get('X-Echo-Chunk')
      });
    }
    return entries;
  }

  function collectByBook(entries) {
    var map = new Map();
    entries.forEach(function (entry) {
      if (!entry.bookId) return;
      var row = map.get(entry.bookId) || { bookId: entry.bookId, bytes: 0, clips: 0, chapters: new Set() };
      row.bytes += entry.bytes;
      row.clips++;
      if (entry.chapter != null && entry.chapter !== '') row.chapters.add(entry.chapter);
      map.set(entry.bookId, row);
    });
    return Array.from(map.values()).sort(function (a, b) { return b.bytes - a.bytes; });
  }

  function collectNarratorVersions(bookEntries, plan, cache, activeVoice) {
    var groups = new Map();
    bookEntries.forEach(function (entry) {
      if (!entry.voice) return;
      var kbps = Number(entry.kbps) || 64;
      var speed = Number(entry.speed) || 1;
      var id = entry.voice + '|' + kbps + '|' + speed;
      var group = groups.get(id) || {
        id: id, voice: entry.voice, name: voiceNameFor(entry.voice), accent: voiceAccentFor(entry.voice),
        kbps: kbps, speed: speed, bytes: 0, clips: 0, entriesByUrl: new Map()
      };
      group.bytes += entry.bytes;
      group.clips++;
      group.entriesByUrl.set(entry.url, entry);
      groups.set(id, group);
    });
    var versions = Array.from(groups.values()).map(function (group) {
      var ready = 0;
      var total = plan ? plan.chunks.length : group.clips;
      if (plan) {
        var keys = keysForPlan(plan, group.voice, group.speed, group.kbps);
        if (keys) {
          for (var i = 0; i < keys.length; i++) {
            if (group.entriesByUrl.has(keys[i])) ready++;
          }
        }
      } else {
        ready = group.clips;
      }
      var percent = total > 0 ? Math.min(100, Math.floor(ready / total * 100)) : 0;
      return {
        id: group.id, voice: group.voice, name: group.name, accent: group.accent,
        kbps: group.kbps, speed: group.speed, bytes: group.bytes, clips: group.clips,
        ready: ready, total: total, percent: percent, complete: total > 0 && ready === total
      };
    });
    versions.sort(function (a, b) {
      var aActive = a.voice === activeVoice ? 1 : 0;
      var bActive = b.voice === activeVoice ? 1 : 0;
      if (aActive !== bActive) return bActive - aActive;
      if (a.ready !== b.ready) return b.ready - a.ready;
      return b.bytes - a.bytes;
    });
    return versions;
  }

  async function collectStats(bookId) {
    var account = ownerId();
    var book = bookById(bookId);
    var plan = book ? buildPlan(book) : null;
    var info = voiceInfo();
    var quality = window.EchoAudioCodec ? window.EchoAudioCodec.getQuality() : 64;
    var cache = await openCache();
    var selectedKeys = plan && info.kokoro ? keysForPlan(plan, info.voice, info.speed, quality) : [];
    var entries = cache ? await readCacheInfo(cache, new Set(selectedKeys)) : [];
    if (account !== ownerId()) throw Error('Account changed');
    var allBytes = entries.reduce(function (sum, entry) { return sum + entry.bytes; }, 0);
    var bookEntries = entries.filter(function (entry) { return entry.bookId === bookId; });
    var bookBytes = bookEntries.reduce(function (sum, entry) { return sum + entry.bytes; }, 0);
    if (bookBytes > 0 && window.echoKokoro && typeof window.echoKokoro.markBookCached === 'function') {
      window.echoKokoro.markBookCached(bookId);
    }
    var savedBooks = collectByBook(entries);
    var narratorVersions = collectNarratorVersions(bookEntries, plan, cache, info.voice);
    var otherNarratorVersions = narratorVersions.filter(function (v) { return v.voice !== info.voice && v.bytes > 0; });
    var result = {
      bookId: bookId, plan: plan, entries: entries, allBytes: allBytes, bookBytes: bookBytes, savedBooks: savedBooks,
      narratorVersions: narratorVersions, otherNarratorVersions: otherNarratorVersions,
      readyChunks: 0, readyChapters: 0, totalChunks: plan ? plan.chunks.length : 0,
      totalChapters: plan ? plan.chapters.length : 0, keyed: false,
      chapters: plan ? plan.chapters.map(function (chapter) {
        return { index: chapter.index, title: chapter.title, bytes: 0, ready: 0, total: chapter.chunkIndexes.length, full: false, partial: false, durationSeconds: Math.max(0, durationFor(plan.text.slice(chapter.start, chapter.end))) };
      }) : [],
      quality: quality, hasKokoro: info.kokoro, info: info
    };
    if (!plan) return result;
    if (info.kokoro) {
      var keys = selectedKeys;
      if (keys) {
        result.keyed = true;
        var byUrl = new Map();
        entries.forEach(function (entry) { byUrl.set(entry.url, entry); });
        plan.chapters.forEach(function (chapter, index) {
          var stats = result.chapters[index];
          chapter.chunkIndexes.forEach(function (chunkIndex) {
            var entry = byUrl.get(keys[chunkIndex]);
            if (entry && entry.verified) { stats.bytes += entry.bytes; stats.ready++; }
          });
          stats.full = stats.total > 0 && stats.ready === stats.total;
          stats.partial = stats.ready > 0 && !stats.full;
          result.readyChunks += stats.ready;
          if (stats.full) result.readyChapters++;
        });
      }
    } else {
      // Device voice is active. Show storage already saved for this book by chapter header.
      var byChapter = new Map();
      bookEntries.forEach(function (entry) {
        if (entry.chapter == null || entry.chapter === '') return;
        var list = byChapter.get(Number(entry.chapter)) || [];
        list.push(entry);
        byChapter.set(Number(entry.chapter), list);
      });
      result.chapters.forEach(function (stats) {
        var list = byChapter.get(stats.index) || [];
        stats.bytes = list.reduce(function (sum, entry) { return sum + entry.bytes; }, 0);
        stats.ready = 0;
        stats.full = false;
      });
    }
    return result;
  }

  // ---- Job persistence ----------------------------------------------------
  function readSavedJob() {
    try {
      var value = JSON.parse(localStorage.getItem(JOB_KEY + ownerId()) || 'null');
      return value && typeof value === 'object' && typeof value.bookId === 'string' ? value : null;
    } catch (ignore) { return null; }
  }
  function persistJob(job) {
    try {
      if (job && (job.status === 'running' || job.status === 'paused' || job.status === 'error')) {
        localStorage.setItem(JOB_KEY + job.owner, JSON.stringify({
          bookId: job.bookId, voice: job.voice, speed: job.speed,
          quality: job.quality, chapterFilter: job.chapterFilter || null, status: job.status, updatedAt: Date.now()
        }));
      } else {
        localStorage.removeItem(JOB_KEY + ownerId());
      }
    } catch (ignore) {}
  }
  function clearSavedJob() { try { localStorage.removeItem(JOB_KEY + ownerId()); } catch (ignore) {} }

  // ---- Background generation ---------------------------------------------
  function jobPercent(job) {
    return job && job.total ? Math.min(100, Math.floor(job.done / job.total * 100)) : 0;
  }
  function chapterPercent(job) {
    if (!job || !job.plan) return 0;
    var chapter = job.plan.chapters[job.currentChapter];
    if (!chapter || !chapter.chunkIndexes.length) return 0;
    var done = 0;
    chapter.chunkIndexes.forEach(function (index) { if (job.doneSet.has(job.keys[index])) done++; });
    return Math.floor(done / chapter.chunkIndexes.length * 100);
  }
  function recomputeDone(job) {
    if (!job) return;
    job.done = job.scope.filter(function (index) { return job.doneSet.has(job.keys[index]); }).length;
  }
  function readingOffsetFor(book, value) {
    var offset = 0;
    if (value && value.player === book.id && Number.isFinite(value.playerCharacter)) offset = Math.max(0, value.playerCharacter);
    else {
      var positions = value && value.readerPositions;
      var page = positions && Number(positions[book.id]);
      if (Number.isFinite(page) && page > 0) {
        // A saved page number is converted to a rough text offset.
        var pageSize = 1600;
        offset = Math.max(0, page * pageSize);
      }
    }
    return offset;
  }
  function orderChunks(plan, scope, book, value) {
    var offset = readingOffsetFor(book, value);
    var current = 0;
    for (var i = 0; i < plan.starts.length; i++) {
      if (plan.starts[i] <= offset) current = i; else break;
    }
    var after = [], before = [];
    scope.forEach(function (index) { if (index >= current) after.push(index); else before.push(index); });
    return after.concat(before);
  }
  function nextChunkIndex(job) {
    var book = bookById(job.bookId);
    var order = book ? orderChunks(job.plan, job.scope, book, app()) : job.order;
    for (var i = 0; i < order.length; i++) {
      var index = order[i];
      if (!job.doneSet.has(job.keys[index])) return index;
    }
    return -1;
  }
  function requestPersistence() {
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      try { navigator.storage.persist().then(function (ok) { if (ok && panelDevice) { panelDevice.persisted = true; if (dialog && dialog.open) renderPanel(); } }).catch(function () {}); } catch (ignore) {}
    }
  }

  async function start(options) {
    syncOwner();
    var value = app();
    if (!value) return false;
    var settings = options || {};
    var book = bookById(settings.bookId);
    if (!book) return false;
    var info = voiceInfo();
    var voice = settings.voice || info.voice;
    if (!/^kokoro:/.test(String(voice))) return false;
    if (!window.echoKokoro || typeof window.echoKokoro.synthesize !== 'function' || typeof window.echoKokoro.keyFor !== 'function') return false;
    if (!settings.resume && typeof window.echoKokoro.allow === 'function' && !window.echoKokoro.allow()) return false;
    var speed = Math.max(0.1, Number(settings.speed) || info.speed || 1);
    var chapterFilter = Array.isArray(settings.chapters) ? settings.chapters.map(Number).filter(Number.isFinite) : null;
    var plan = buildPlan(book);
    if (!plan || !plan.chunks.length) return false;
    var scope = [];
    plan.chapters.forEach(function (chapter) {
      if (!chapterFilter || chapterFilter.indexOf(chapter.index) !== -1) scope.push.apply(scope, chapter.chunkIndexes);
    });
    if (!scope.length) return false;
    var quality = settings.quality || window.EchoAudioCodec?.getQuality() || 64;
    var keys = keysForPlan(plan, voice, speed, quality);
    if (!keys) return false;
    var order = orderChunks(plan, scope, book, value);
    var token = ++jobToken;
    var job = {
      token: token, owner: owner, quality: quality, bookId: book.id, voice: voice, speed: speed, chapterFilter: chapterFilter,
      plan: plan, keys: keys, doneSet: new Set(), order: order, scope: scope,
      total: scope.length, done: 0,
      status: settings.paused ? 'paused' : 'running', error: '', currentChapter: -1, bytesAdded: 0,
      startedAt: Date.now(), resumed: Boolean(settings.resume), onDone: settings.onDone || null
    };
    activeJob = job;
    persistJob(job);
    if (!settings.paused) requestPersistence();
    emit();
    runJob(job);
    return true;
  }

  function current(job) {
    return job === activeJob && job.token === jobToken && job.owner === ownerId();
  }
  async function verifyScope(job) {
    var cache = await openCache();
    if (!cache) throw Error('Offline storage is unavailable. Allow site storage and retry');
    var verified = new Set();
    var present = new Set((await cache.keys()).map(requestUrl));
    for (var index of job.scope) {
      if (!current(job)) return;
      var key = job.keys[index];
      if (present.has(key) && await window.echoKokoro.verifiedClip(cache, key)) verified.add(key);
    }
    job.doneSet = verified;
    recomputeDone(job);
  }
  async function runJob(job, skipInitialVerify) {
    try {
      if (!skipInitialVerify) {
        await verifyScope(job);
        if (!current(job)) return;
        emit();
      }
      while (true) {
        if (!current(job)) return;
        while (job.status === 'paused') {
          await sleep(220);
          if (!current(job)) return;
        }
        if (job.status !== 'running') return;
        // Dynamically reprioritise remaining passages around the current reading position.
        var index = nextChunkIndex(job);
        if (index === -1) break;
        var key = job.keys[index];
        // Let playback use the worker first when it needs a new passage.
        var waitedForPlayback = false;
        while (window.echoKokoro.busy && window.echoKokoro.busy()) {
          waitedForPlayback = true;
          await sleep(120);
          if (!current(job)) return;
          if (job.status !== 'running') break;
        }
        if (!current(job)) return;
        if (job.status !== 'running') continue;
        if (waitedForPlayback) {
          index = nextChunkIndex(job);
          if (index === -1) break;
          key = job.keys[index];
        }
        var chapterIndex = job.plan.chapterOfChunk[index];
        job.currentChapter = Number.isFinite(chapterIndex) ? chapterIndex : -1;
        emit();
        var result = await window.echoKokoro.synthesize({
          bookId: job.bookId, voice: job.voice, speed: job.speed,
          quality: job.quality, offset: job.plan.starts[index], isCurrent: function () { return current(job); },
          text: job.plan.chunks[index], chapterIndex: chapterIndex, chunkIndex: index
        });
        if (!current(job)) return;
        if (!result?.verified || result.key !== key || !result.bytes) throw Error('Could not verify saved audio');
        job.doneSet.add(key);
        recomputeDone(job);
        if (!result.cached && result.bytes) job.bytesAdded += result.bytes;
        emit();
        await sleep(0);
      }
      if (!current(job)) return;
      await verifyScope(job);
      if (!current(job)) return;
      if (job.done !== job.total) throw Error('Some saved audio is missing or unreadable');
      job.status = 'complete';
      scheduleStatsRefresh();
      refreshOfflineMap();
      persistJob(job);
      emit();
      announce(job.total === job.plan.chunks.length ? 'Audiobook is ready offline.' : 'Selected chapters are ready offline.');
      if (typeof job.onDone === 'function') { try { job.onDone(); } catch (ignore) {} }
    } catch (error) {
      if (!current(job)) return;
      var message = String(error && error.message || error || 'Could not make audio.');
      if (/Cancelled/i.test(message) && job.status === 'running') {
        await sleep(650);
        if (!current(job)) return;
        if (job.status === 'running') { runJob(job, true); return; }
      }
      job.status = 'error';
      if (error?.name === 'QuotaExceededError') message = 'Storage full. Free some space and retry';
      else if (navigator.onLine === false && /fetch|network|model|load/i.test(message)) {
        message = 'You appear to be offline. Connect to download the voice model, or play passages already saved offline';
      }
      job.error = message + ' · ' + (job.total - job.done) + ' of ' + job.total + ' passages remaining';
      scheduleStatsRefresh();
      persistJob(job);
      emit();
      announce('Audiobook download paused: ' + job.error + '. Open Audiobook storage to try again.');
    }
  }

  function pauseJob() {
    syncOwner();
    if (!activeJob || activeJob.status !== 'running') return;
    activeJob.status = 'paused';
    persistJob(activeJob);
    emit();
  }
  function resumeJob() {
    syncOwner();
    if (!activeJob || activeJob.status !== 'paused') return;
    activeJob.status = 'running';
    persistJob(activeJob);
    emit();
  }
  function cancelJob() {
    syncOwner();
    jobToken++;
    if (activeJob) {
      activeJob.status = 'cancelled';
      activeJob = null;
    }
    clearSavedJob();
    emit();
    scheduleStatsRefresh();
  }
  function retryJob() {
    syncOwner();
    var job = activeJob;
    if (!job) return;
    clearSavedJob();
    start({ bookId: job.bookId, voice: job.voice, speed: job.speed, chapters: job.chapterFilter, quality: job.quality, resume: true });
  }

  async function maybeResume() {
    syncOwner();
    var saved = readSavedJob();
    if (!saved || activeJob || !['paused','error','running'].includes(saved.status)) return;
    var shell = document.querySelector('.app-shell');
    if (shell && shell.hidden) return;
    var value = app();
    if (!value || value.experimentalVoiceOptIn !== true) return;
    var info = voiceInfo();
    if (!info.kokoro || info.voice !== saved.voice || Number(info.speed) !== Number(saved.speed)) return;
    if (!bookById(saved.bookId)) { clearSavedJob(); return; }
    if (window.echoKokoro && typeof window.echoKokoro.approve === 'function') window.echoKokoro.approve();
    start({
      bookId: saved.bookId, quality: saved.quality, paused: saved.status !== 'running', voice: saved.voice, speed: saved.speed,
      chapters: Array.isArray(saved.chapterFilter) ? saved.chapterFilter : null, resume: true
    });
  }

  // ---- Deleting saved audio ------------------------------------------------
  async function removeKeys(cache, keys) {
    if (!cache) return 0;
    var count = 0;
    for (var i = 0; i < keys.length; i++) {
      if (await cache.delete(keys[i])) count++;
    }
    return count;
  }
  async function deleteChapterAudio(bookId, chapterIndex) {
    syncOwner();
    var book = bookById(bookId);
    if (!book) return 0;
    var plan = buildPlan(book);
    if (!plan.chapters[chapterIndex]) return 0;
    var account = ownerId();
    if (activeJob && activeJob.bookId === bookId) cancelJob();
    var info = voiceInfo();
    var cache = await openCache();
    if (!cache) throw Error('Offline storage is unavailable');
    var entries = await readCacheInfo(cache);
    if (account !== ownerId()) return 0;
    var keys = new Set();
    if (info.kokoro) {
      var quality = window.EchoAudioCodec ? window.EchoAudioCodec.getQuality() : 64;
      var keysForBook = keysForPlan(plan, info.voice, info.speed, quality);
      var chapter = plan.chapters[chapterIndex];
      if (keysForBook && chapter) chapter.chunkIndexes.forEach(function (index) { keys.add(keysForBook[index]); });
    }
    entries.forEach(function (entry) {
      if (entry.bookId === bookId && entry.chapter === String(chapterIndex) && entry.voice === (info.voice || entry.voice)) keys.add(entry.url);
    });
    if (!keys.size) return 0;
    var removed = await removeKeys(cache, Array.from(keys));
    if (account !== ownerId()) return removed;
    emit();
    scheduleStatsRefresh();
    return removed;
  }
  async function deleteBookAudio(bookId) {
    syncOwner();
    var account = ownerId();
    if (activeJob && activeJob.bookId === bookId) cancelJob();
    var book = bookById(bookId);
    var cache = await openCache();
    if (!cache) throw Error('Offline storage is unavailable');
    var entries = await readCacheInfo(cache);
    if (account !== ownerId()) return 0;
    var keys = new Set();
    entries.forEach(function (entry) {
      if (entry.bookId === bookId) keys.add(entry.url);
    });
    if (book) {
      var plan = buildPlan(book);
      var info = voiceInfo();
      if (info.kokoro) {
        var keysForBook = keysForPlan(plan, info.voice, info.speed);
        if (keysForBook) keysForBook.forEach(function (key) { keys.add(key); });
      }
    }
    var removed = await removeKeys(cache, Array.from(keys));
    if (account !== ownerId()) return removed;
    emit();
    scheduleStatsRefresh();
    return removed;
  }

  // ---- Reader indicator and panel -----------------------------------------
  function updateIndicator() {
    var nodes = document.querySelectorAll('[data-audiobook-indicator]');
    if (!nodes.length) return;
    var job = activeJob;
    var show = Boolean(job && job.status === 'running');
    Array.prototype.forEach.call(nodes, function (node) {
      node.hidden = !show;
      if (!show) return;
      var chapter = job.plan.chapters[job.currentChapter];
      var label = chapter ? chapter.title + ' · ' + chapterPercent(job) + '%' : 'Preparing audiobook…';
      node.innerHTML = '<span class="audiobook-indicator-spin" aria-hidden="true"></span><span class="audiobook-indicator-text">' + esc(label) + '</span>';
      node.setAttribute('aria-label', 'Downloading audiobook. ' + label + '. Open Audiobook storage.');
    });
  }
  function mountIndicator() {
    var toolbar = document.querySelector('#reader-content .reader-toolbar');
    if (!toolbar) { updateIndicator(); return; }
    if (!toolbar.querySelector('[data-audiobook-indicator]')) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'audiobook-indicator';
      button.setAttribute('data-audiobook-indicator', '');
      button.setAttribute('aria-haspopup', 'dialog');
      button.hidden = true;
      var close = toolbar.querySelector('[data-close-reader]');
      if (close && close.parentNode === toolbar) toolbar.insertBefore(button, close);
      else toolbar.appendChild(button);
    }
    updateIndicator();
  }
  function emit() {
    updateIndicator();
    if (dialog && dialog.open) scheduleRender();
    if (activeJob && activeJob.status === 'running' && dialog && dialog.open) scheduleStatsRefresh();
    try {
      if (typeof window.dispatchEvent === 'function' && typeof window.CustomEvent === 'function') {
        window.dispatchEvent(new window.CustomEvent('echo:audiobook-change', { detail: { job: activeJob ? { bookId: activeJob.bookId, status: activeJob.status, percent: jobPercent(activeJob) } : null } }));
      }
    } catch (ignore) {}
  }
  function scheduleRender() {
    if (renderTimer) return;
    renderTimer = setTimeout(function () { renderTimer = null; renderPanel(); }, 70);
  }
  function scheduleStatsRefresh() {
    if (!dialog || !dialog.open) return;
    if (statsTimer) { statsPending = true; return; }
    statsTimer = setTimeout(async function () {
      try { await refreshStats(); }
      finally {
        statsTimer = null;
        if (statsPending) { statsPending = false; scheduleStatsRefresh(); }
      }
    }, 500);
  }
  async function refreshStats() {
    if (!dialog || !dialog.open || !dialogBookId) return;
    var serial = ++statsSerial, account = ownerId();
    var bookId = dialogBookId;
    var stats;
    try { stats = await collectStats(bookId); } catch (error) { stats = null; }
    if (account !== ownerId() || serial !== statsSerial || bookId !== dialogBookId) return;
    panelStats = stats;
    renderPanel();
  }
  async function refreshDevice() {
    panelDevice = null;
    if (navigator.storage && typeof navigator.storage.estimate === 'function') {
      try {
        var estimate = await navigator.storage.estimate();
        if (estimate && Number(estimate.quota) > 0) {
          var persisted = false;
          if (typeof navigator.storage.persisted === 'function') {
            try { persisted = await navigator.storage.persisted(); } catch (ignore) {}
          }
          panelDevice = { usage: Number(estimate.usage) || 0, quota: Number(estimate.quota) || 0, persisted: persisted };
        }
      } catch (ignore) {}
    }
    if (dialog && dialog.open) renderPanel();
  }

  function ensureDialog() {
    if (dialog) return dialog;
    dialog = document.createElement('dialog');
    dialog.id = 'audiobook-storage-dialog';
    dialog.className = 'audiobook-dialog';
    dialog.setAttribute('aria-labelledby', 'audiobook-storage-title');
    dialog.innerHTML = '<div class="audiobook-sheet">' +
      '<header class="audiobook-head"><div><span class="eyebrow">ON THIS DEVICE</span><h2 id="audiobook-storage-title">Audiobook storage</h2></div>' +
      '<button type="button" class="audiobook-close" data-ab-action="close" aria-label="Close audiobook storage">' + icon('close', 18) + '</button></header>' +
      '<label class="audiobook-book-picker" hidden>Book<select data-ab-book aria-label="Choose a book"></select></label>' +
      '<div class="audiobook-scroll" data-ab-scroll></div></div>';
    dialog.querySelector('[data-ab-book]').addEventListener('change', function (event) {
      syncOwner();
      if (dialog.open) showStorageBook(event.target.value);
    });
    dialog.addEventListener('click', function (event) {
      if (event.target === dialog) { closeStorage(); return; }
      var action = event.target.closest && event.target.closest('[data-ab-action]');
      if (!action) return;
      var account = ownerId();
      handleAction(action.dataset.abAction, action.dataset.abId || '', action).catch(function () {
        if (account !== ownerId()) return;
        scheduleStatsRefresh();
        announce('Could not update saved audio. Please try again.');
      });
    });
    dialog.addEventListener('cancel', function (event) { event.preventDefault(); closeStorage(); });
    dialog.addEventListener('close', function () {
      if (opener && opener.isConnected) { try { opener.focus({ preventScroll: true }); } catch (ignore) {} }
      opener = null;
      panelStats = null;
      dialogBookId = null;
    });
    document.body.appendChild(dialog);
    return dialog;
  }

  function closeStorage() {
    if (dialog && dialog.open) dialog.close();
  }

  function openStorage(bookId, trigger) {
    syncOwner();
    var value = app();
    var books = value && Array.isArray(value.books) ? value.books : [];
    if (bookId && !bookById(bookId)) return false;
    var book = bookById(bookId) || bookById(activeJob && activeJob.bookId) || bookById(value && value.player) || books[0];
    opener = trigger || null;
    var sheet = ensureDialog();
    // Keep the selector outside the live progress area. A refresh must not interrupt it.
    var select = sheet.querySelector('[data-ab-book]');
    select.parentElement.hidden = Boolean(bookId) || books.length < 2;
    select.innerHTML = select.parentElement.hidden ? '' : books.map(function (entry) {
      return '<option value="' + esc(entry.id) + '">' + esc(entry.title) + '</option>';
    }).join('');
    if (!sheet.open) sheet.showModal();
    if (!book) {
      dialogBookId = panelStats = null;
      sheet.querySelector('[data-ab-scroll]').innerHTML = '<p class="audiobook-note">Add a book to your library to manage audiobook downloads.</p>';
      return true;
    }
    showStorageBook(book.id);
    refreshDevice();
    maybeResume();
    return true;
  }

  function showStorageBook(id) {
    if (!id || !bookById(id)) return;
    dialogBookId = id;
    panelStats = null;
    dialog.querySelector('[data-ab-book]').value = id;
    dialog.querySelector('[data-ab-scroll]').scrollTop = 0;
    renderPanel();
    refreshStats();
  }

  function sectionQuality(plan, quality) {
    var duration = plan ? plan.durationSeconds : 0;
    var estimate = window.EchoAudioCodec ? window.EchoAudioCodec.estimateBytes(duration, quality) : duration * quality * 1000 / 8;
    var options = [
      [32, 'Compact', '32 kbps · ~14.4 MB/h'],
      [64, 'Default', '64 kbps · ~28.8 MB/h'],
      [96, 'High', '96 kbps · ~43.2 MB/h']
    ];
    return '<section class="audiobook-section audiobook-quality" aria-labelledby="ab-quality-title">' +
      '<h3 id="ab-quality-title">Estimated audiobook storage</h3>' +
      '<div class="audiobook-duration"><span>Book listening duration</span><strong>' + esc(formatDuration(duration)) + '</strong></div>' +
      '<div class="audiobook-quality-label">Audio quality</div>' +
      '<div class="audiobook-quality-options" role="radiogroup" aria-label="Audio quality">' +
      options.map(function (entry) {
        var on = Number(quality) === entry[0];
        return '<button type="button" class="audiobook-quality-option' + (on ? ' is-active' : '') + '" role="radio" aria-checked="' + (on ? 'true' : 'false') + '" data-ab-action="quality" data-ab-id="' + entry[0] + '" data-ab-key="q-' + entry[0] + '"><strong>' + entry[1] + '</strong><span>' + entry[2] + '</span></button>';
      }).join('') + '</div>' +
      '<div class="audiobook-estimate"><span>Estimated audio storage</span><strong data-ab-estimate>' + esc(formatBytes(estimate)) + '</strong></div>' +
      '<p class="audiobook-note">Estimates exclude shared AI model files and cache overhead. Actual storage is measured from saved compressed audio files.</p>' +
      '</section>';
  }

  function sectionChapters(stats, plan, job, info, quality) {
    if (!plan) return '';
    var rows = plan.chapters.map(function (chapter) {
      var chapterStats = stats ? stats.chapters[chapter.index] : null;
      var bytes = chapterStats ? chapterStats.bytes : 0;
      var full = chapterStats && chapterStats.full;
      var partial = chapterStats && chapterStats.partial;
      var est = chapterStats ? (window.EchoAudioCodec ? window.EchoAudioCodec.estimateBytes(chapterStats.durationSeconds, quality) : 0) : 0;
      var status = !stats ? 'Checking saved audio…' : full ? 'Available offline' : partial ? (chapterStats.ready + '/' + chapterStats.total + ' passages saved') : 'Not downloaded';
      if (stats && !stats.hasKokoro && stats.keyed === false && bytes > 0) status = 'Stored';
      var meta = [];
      if (bytes > 0) meta.push(formatBytes(bytes) + ' saved');
      else if (est > 0 && !full) meta.push('~' + formatBytes(est));
      meta.push(status);
      var actions = '';
      var downloading = job && job.status === 'running' && job.plan === plan && job.chapterFilter && job.chapterFilter.length === 1 && job.chapterFilter[0] === chapter.index;
      if (downloading) {
        actions += '<span class="audiobook-chapter-working" role="status">Downloading…</span>';
      } else if (info.kokoro && stats && !full) {
        actions += '<button type="button" class="audiobook-chapter-button" data-ab-action="download-chapter" data-ab-id="' + chapter.index + '" data-ab-key="d-' + chapter.index + '">' + (partial ? 'Finish' : 'Download') + '</button>';
      }
      if (bytes > 0) {
        actions += '<button type="button" class="audiobook-chapter-button is-danger" data-ab-action="delete-chapter" data-ab-id="' + chapter.index + '" data-ab-key="x-' + chapter.index + '" aria-label="Delete saved audio for ' + esc(chapter.title) + '">Delete</button>';
      }
      return '<div class="audiobook-chapter" data-ab-chapter="' + chapter.index + '">' +
        '<div class="audiobook-chapter-info"><strong>' + esc(chapter.title) + '</strong><span>' + esc(meta.join(' · ')) + '</span></div>' +
        '<div class="audiobook-chapter-actions">' + actions + '</div></div>';
    }).join('');
    return '<section class="audiobook-section" aria-labelledby="ab-chapters-title">' +
      '<h3 id="ab-chapters-title">Chapters</h3>' +
      '<div class="audiobook-chapters">' + (rows || '<div class="audiobook-note">This book has no readable text yet.</div>') + '</div></section>';
  }

  async function deleteNarratorAudio(bookId, versionId) {
    syncOwner();
    var parts = String(versionId || '').split('|');
    var targetVoice = parts[0] || '';
    var targetKbps = Number(parts[1]) || 0;
    var targetSpeed = Number(parts[2]) || 0;
    if (!targetVoice) return 0;
    var account = ownerId();
    if (activeJob && activeJob.bookId === bookId && activeJob.voice === targetVoice) cancelJob();
    var cache = await openCache();
    if (!cache) throw Error('Offline storage is unavailable');
    var entries = await readCacheInfo(cache);
    if (account !== ownerId()) return 0;
    var keys = [];
    entries.forEach(function (entry) {
      if (entry.bookId !== bookId || entry.voice !== targetVoice) return;
      if (targetKbps && entry.kbps && entry.kbps !== targetKbps) return;
      if (targetSpeed && entry.speed && Math.abs(entry.speed - targetSpeed) > 0.01) return;
      keys.push(entry.url);
    });
    if (!keys.length) return 0;
    var removed = await removeKeys(cache, keys);
    if (account !== ownerId()) return removed;
    emit();
    scheduleStatsRefresh();
    return removed;
  }

  function applyNarratorSelection(voice, kbps, speed) {
    var value = app();
    if (!value || !voice) return;
    if (kbps && window.EchoAudioCodec) window.EchoAudioCodec.setQuality(Number(kbps));
    if (speed && Number.isFinite(Number(speed)) && Number(speed) > 0) value.speed = Number(speed);
    value.voice = voice;
    if (window.echoKokoro && typeof window.echoKokoro.approve === 'function') window.echoKokoro.approve();
    document.querySelectorAll('#reader-voice, #voice-setting').forEach(function (el) { el.value = voice; });
    if (window.echoVoicePicker && typeof window.echoVoicePicker.sync === 'function') window.echoVoicePicker.sync();
    if (typeof save === 'function') save();
  }

  function sectionNarrators(stats, info) {
    if (!stats || !Array.isArray(stats.narratorVersions) || !stats.narratorVersions.length) return '';
    var rows = stats.narratorVersions.map(function (v) {
      var status = v.complete ? 'Available offline' : (v.ready + '/' + v.total + ' passages');
      var meta = [formatKbps(v.kbps), v.speed !== 1 ? v.speed + '×' : '', formatBytes(v.bytes), status].filter(Boolean).join(' · ');
      var activeBadge = v.voice === info.voice ? ' · Active' : '';
      var actions = '<button type="button" class="audiobook-chapter-button" data-ab-action="play-narrator" data-ab-id="' + esc(v.id) + '" data-ab-key="pn-' + esc(v.id) + '">Play</button>';
      if (!v.complete) {
        actions += '<button type="button" class="audiobook-chapter-button" data-ab-action="resume-narrator" data-ab-id="' + esc(v.id) + '" data-ab-key="rn-' + esc(v.id) + '">Resume</button>';
      }
      actions += '<button type="button" class="audiobook-chapter-button is-danger" data-ab-action="delete-narrator" data-ab-id="' + esc(v.id) + '" data-ab-key="dn-' + esc(v.id) + '" aria-label="Delete ' + esc(v.name) + ' recording">Delete</button>';
      return '<div class="audiobook-saved-row">' +
        '<div class="audiobook-chapter-info"><strong>' + esc(v.name + ' · ' + v.accent + activeBadge) + '</strong><span>' + esc(meta) + '</span></div>' +
        '<div class="audiobook-chapter-actions">' + actions + '</div></div>';
    }).join('');
    return '<section class="audiobook-section" aria-labelledby="ab-narrators-title">' +
      '<h3 id="ab-narrators-title">Downloaded narrators for this book</h3>' +
      '<div class="audiobook-chapters">' + rows + '</div></section>';
  }

  function sectionSavedBooks(stats, currentBookId) {
    if (!stats || !Array.isArray(stats.savedBooks) || !stats.savedBooks.length) return '';
    var rows = stats.savedBooks.map(function (entry) {
      var target = bookById(entry.bookId);
      var title = target ? target.title : 'Removed book';
      var isCurrent = entry.bookId === currentBookId;
      var meta = formatBytes(entry.bytes) + ' · ' + entry.clips + (entry.clips === 1 ? ' passage' : ' passages');
      return '<div class="audiobook-saved-row">' +
        '<div class="audiobook-chapter-info"><strong>' + esc(title) + (isCurrent ? ' (current)' : '') + '</strong><span>' + esc(meta) + '</span></div>' +
        '<div class="audiobook-chapter-actions">' +
        (!isCurrent && target ? '<button type="button" class="audiobook-chapter-button" data-ab-action="open-book" data-ab-id="' + esc(entry.bookId) + '" data-ab-key="o-' + esc(entry.bookId) + '">Manage</button>' : '') +
        '<button type="button" class="audiobook-chapter-button is-danger" data-ab-action="delete-other-book" data-ab-id="' + esc(entry.bookId) + '" data-ab-key="del-' + esc(entry.bookId) + '" aria-label="Delete saved audio for ' + esc(title) + '">Delete</button>' +
        '</div></div>';
    }).join('');
    return '<section class="audiobook-section" aria-labelledby="ab-saved-title">' +
      '<h3 id="ab-saved-title">Downloaded audiobooks</h3>' +
      '<div class="audiobook-chapters">' + rows + '</div></section>';
  }

  function renderPanel() {
    syncOwner();
    if (!dialog || !dialog.open || !dialogBookId) return;
    var scroll = dialog.querySelector('[data-ab-scroll]');
    if (!scroll) return;
    var book = bookById(dialogBookId);
    if (!book) { scroll.innerHTML = '<div class="audiobook-note">This book is no longer in your library.</div>'; return; }
    var stats = panelStats && panelStats.bookId === dialogBookId ? panelStats : null;
    var plan = stats && stats.plan ? stats.plan : buildPlan(book);
    var info = stats && stats.info ? stats.info : voiceInfo();
    var quality = window.EchoAudioCodec ? window.EchoAudioCodec.getQuality() : 64;
    var job = activeJob && activeJob.bookId === dialogBookId ? activeJob : null;

    var storedBytes = stats ? stats.bookBytes : 0;
    var estimate = window.EchoAudioCodec ? window.EchoAudioCodec.estimateBytes(plan ? plan.durationSeconds : 0, quality) : 0;
    var totalChunks = plan ? plan.chunks.length : 0;
    var readyChunks = stats ? stats.readyChunks : 0;
    var remainingChunks = Math.max(0, totalChunks - readyChunks);
    var remainingEstimate = totalChunks > 0 ? estimate * (remainingChunks / totalChunks) : estimate;
    var percent = totalChunks ? Math.min(100, Math.floor(readyChunks / totalChunks * 100)) : 0;
    var totalChapters = plan ? plan.chapters.length : 0;
    var readyChapters = stats ? stats.readyChapters : 0;
    var allReady = totalChunks > 0 && readyChunks === totalChunks;
    var freeBytes = panelDevice && panelDevice.quota > 0 ? Math.max(0, panelDevice.quota - panelDevice.usage) : null;
    var insufficient = freeBytes !== null && remainingChunks > 0 && remainingEstimate > freeBytes;
    var lowSpace = freeBytes !== null && !insufficient && remainingChunks > 0 && (freeBytes - remainingEstimate) < 50000000;
    var voiceLine = info.kokoro ? (info.name + ' · ' + voiceAccentFor(info.voice) + ' · Kokoro AI') : 'Offline downloads require Kokoro AI';
    var qualityLine = info.kokoro ? (' · ' + formatKbps(quality)) : '';
    var speedLine = info.speed !== 1 ? ' · ' + info.speed + '× speed' : '';
    var otherJob = activeJob && activeJob.bookId !== dialogBookId && (activeJob.status === 'running' || activeJob.status === 'paused' || activeJob.status === 'error') ? activeJob : null;

    var active = document.activeElement;
    var activeKey = active && scroll.contains(active) ? active.dataset.abKey : '';
    var scrollTop = scroll.scrollTop;

    var html = '';
    html += '<section class="audiobook-book-card" aria-label="Book audio summary">' +
      '<div class="audiobook-book-title">' + esc(book.title) + '</div>' +
      '<div class="audiobook-book-author">' + esc(voiceLine + qualityLine + speedLine) + '</div>' +
      '<div class="audiobook-size-row"><strong>' + esc(stats ? formatBytes(storedBytes) : '…') + '</strong>' +
      '<span>' + esc(remainingChunks > 0 ? '~' + formatBytes(remainingEstimate) + ' remaining (' + formatBytes(estimate) + ' est. total)' : 'All passages saved') + '</span></div>' +
      '<div class="audiobook-ready-row"><strong>' + esc(percent) + '%</strong> available offline<span>' +
      esc(allReady ? readyChapters + ' of ' + totalChapters + ' chapters ready (' + readyChunks + '/' + totalChunks + ' passages)' : readyChunks + ' of ' + totalChunks + ' passages downloaded') + '</span></div>' +
      '<div class="audiobook-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + percent + '" aria-label="Audiobook available offline"><i style="width:' + percent + '%"></i></div>' +
      '</section>';

    if (info.kokoro && stats && readyChunks === 0 && stats.otherNarratorVersions && stats.otherNarratorVersions.length) {
      var existing = stats.otherNarratorVersions[0];
      html += '<section class="audiobook-job audiobook-other-job" role="status">' +
        '<div class="audiobook-job-head"><strong>Downloaded recording uses ' + esc(existing.name) + ' (' + esc(existing.accent) + ')</strong>' +
        '<span>' + esc(existing.ready + ' of ' + existing.total + ' passages · ' + formatKbps(existing.kbps) + ' · ' + formatBytes(existing.bytes) + '. Generating with ' + info.name + ' keeps ' + existing.name + '’s recording and uses ~' + formatBytes(estimate) + ' additional storage.') + '</span></div>' +
        '<div class="audiobook-job-actions">' +
        '<button type="button" class="audiobook-button is-primary" data-ab-action="play-narrator" data-ab-id="' + esc(existing.id) + '" data-ab-key="use-existing">Continue with ' + esc(existing.name) + '</button>' +
        '<button type="button" class="audiobook-button" data-ab-action="download-all" data-ab-key="gen-new">Generate ' + esc(info.name) + '</button>' +
        '</div></section>';
    }

    if (otherJob) {
      var otherBook = bookById(otherJob.bookId);
      html += '<section class="audiobook-job audiobook-other-job" role="status">' +
        '<div class="audiobook-job-head"><strong>Another download is ' + esc(otherJob.status === 'running' ? 'in progress' : otherJob.status) + '</strong>' +
        '<span>' + esc((otherBook ? otherBook.title : 'Another book') + ' · ' + jobPercent(otherJob) + '% · ' + voiceNameFor(otherJob.voice) + ' · ' + otherJob.quality + ' kbps') + '</span></div>' +
        '<div class="audiobook-job-actions"><button type="button" class="audiobook-button" data-ab-action="open-book" data-ab-id="' + esc(otherJob.bookId) + '" data-ab-key="other-job">View download</button></div></section>';
    }

    if (insufficient) {
      html += '<p class="audiobook-warning" role="alert">Not enough browser storage for this full download (~' + esc(formatBytes(remainingEstimate)) + ' needed, ' + esc(formatBytes(freeBytes)) + ' available). Try Compact (32 kbps), download single chapters, or delete saved audio first.</p>';
    } else if (lowSpace) {
      html += '<p class="audiobook-warning" role="note">Storage is running low. About ' + esc(formatBytes(freeBytes)) + ' is currently available for this app.</p>';
    }

    if (!info.kokoro) {
      html += '<p class="audiobook-warning" role="note">Select a Kokoro AI voice in Voice settings to generate offline audio. You can still delete audio stored on this device.</p>';
    }

    if (job && (job.status === 'running' || job.status === 'paused' || job.status === 'error')) {
      var jp = jobPercent(job);
      var chapter = job.plan.chapters[job.currentChapter];
      var diffMeta = (job.voice !== info.voice || Number(job.speed) !== Number(info.speed) || Number(job.quality) !== Number(quality))
        ? ' (' + voiceNameFor(job.voice) + ' · ' + job.speed + '× · ' + job.quality + ' kbps)' : '';
      var title = (job.status === 'running' ? 'Preparing audiobook…' : job.status === 'paused' ? 'Download paused' : 'Download stopped') + diffMeta;
      var subtitle = job.status === 'error' ? job.error : job.status === 'paused' ? (job.total - job.done) + ' of ' + job.total + ' passages remaining' : chapter ? chapter.title + ' · ' + chapterPercent(job) + '% · saved passages can be played now' : (jp >= 100 ? 'Finishing…' : 'Preparing…');
      var buttons = job.status === 'running'
        ? '<button type="button" class="audiobook-button" data-ab-action="pause" data-ab-key="pause">Pause</button><button type="button" class="audiobook-button" data-ab-action="cancel" data-ab-key="cancel">Cancel</button>'
        : job.status === 'paused'
          ? '<button type="button" class="audiobook-button is-primary" data-ab-action="resume" data-ab-key="resume">Resume</button><button type="button" class="audiobook-button" data-ab-action="cancel" data-ab-key="cancel">Cancel</button>'
          : '<button type="button" class="audiobook-button is-primary" data-ab-action="retry" data-ab-key="retry">Try again</button><button type="button" class="audiobook-button" data-ab-action="cancel" data-ab-key="cancel">Dismiss</button>';
      html += '<section class="audiobook-job" role="status" aria-live="polite">' +
        '<div class="audiobook-job-head"><strong>' + esc(title) + '</strong><span>' + esc(subtitle) + '</span></div>' +
        '<div class="audiobook-job-bar" aria-hidden="true"><i style="width:' + jp + '%"></i></div>' +
        '<div class="audiobook-job-actions">' + buttons + '</div></section>';
    } else if (allReady) {
      html += '<section class="audiobook-job is-complete" role="status"><div class="audiobook-job-head"><strong>Audiobook ready offline</strong><span>All chapters are saved on this device.</span></div></section>';
    } else if (info.kokoro) {
      html += '<div class="audiobook-primary-row"><button type="button" class="audiobook-button is-primary audiobook-primary" data-ab-action="download-all" data-ab-key="download-all" ' + (stats ? '' : 'disabled') + '>' + icon('headphones', 17) + '<span>' + (readyChunks > 0 ? 'Continue downloading audiobook' : 'Download audiobook') + '</span></button></div>';
      if (readyChunks > 0) {
        html += '<p class="audiobook-note audiobook-listen-note">Already-saved passages can be played right away while the rest download.</p>';
      }
    }

    html += sectionNarrators(stats, info);
    html += sectionQuality(plan, quality);
    html += sectionChapters(stats, plan, job, info, quality);
    html += sectionSavedBooks(stats, dialogBookId);

    var modelBytes = 0;
    try { modelBytes = Number(localStorage.getItem(MODEL_KEY)) || 0; } catch (ignore) {}
    var modelText = modelBytes > 0 ? formatBytes(modelBytes) + ' shared' : 'About 92 MB when used';
    var deviceText = 'Not available in this browser';
    if (freeBytes !== null) {
      deviceText = formatBytes(freeBytes) + ' available for this app';
    }
    var persistText = panelDevice && panelDevice.quota > 0 ? (panelDevice.persisted ? 'Protected from automatic cleanup' : 'Browser may clear when device is full') : 'Managed by browser';
    html += '<section class="audiobook-section audiobook-device" aria-labelledby="ab-device-title">' +
      '<h3 id="ab-device-title">Storage on this device</h3>' +
      '<div class="audiobook-storage-row"><span>Downloaded audiobooks</span><strong>' + esc(formatBytes(stats ? stats.allBytes : 0)) + '</strong></div>' +
      '<div class="audiobook-storage-row"><span>Shared Kokoro AI model</span><strong>' + esc(modelText) + '</strong></div>' +
      '<p class="audiobook-note">The Kokoro AI model is downloaded once and shared by every book. Your browser manages its files, so it is not part of the audiobook total.</p>' +
      '<div class="audiobook-storage-row"><span>Device storage estimate</span><strong>' + esc(deviceText) + '</strong></div>' +
      '<div class="audiobook-storage-row"><span>Storage protection</span><strong>' + esc(persistText) + '</strong></div>' +
      '<p class="audiobook-note">Browsers can pause downloads when the app is closed or the device is locked. Saved passages are kept, and an unfinished download resumes when you return.</p>' +
      '</section>';

    if (storedBytes > 0) {
      html += '<footer class="audiobook-foot"><button type="button" class="audiobook-button is-danger audiobook-delete" data-ab-action="delete-book" data-ab-key="delete-book">' + icon('trash', 16) + '<span>Delete downloaded audio</span></button>' +
        '<p class="audiobook-note">Your book, bookmarks and reading progress stay.</p></footer>';
    }

    scroll.innerHTML = html;
    scroll.scrollTop = scrollTop;
    if (activeKey) {
      var focusTarget = scroll.querySelector('[data-ab-key="' + activeKey + '"]');
      if (focusTarget && !focusTarget.disabled) { try { focusTarget.focus({ preventScroll: true }); } catch (ignore) {} }
    }
  }

  async function handleAction(action, id, button) {
    syncOwner();
    var value = app();
    if (!value) return;
    if (action === 'close') { closeStorage(); return; }
    if (action === 'quality') {
      if (window.EchoAudioCodec) window.EchoAudioCodec.setQuality(Number(id));
      panelStats = null;
      renderPanel();
      scheduleStatsRefresh();
      return;
    }
    if (action === 'download-all') {
      var started = await start({ bookId: dialogBookId, chapters: null });
      if (!started) announce('Choose a Kokoro AI voice and allow Kokoro before downloading audio.');
      scheduleStatsRefresh();
      return;
    }
    if (action === 'download-chapter') {
      var chapterStarted = await start({ bookId: dialogBookId, chapters: [Number(id)] });
      if (!chapterStarted) announce('Choose a Kokoro AI voice and allow Kokoro before downloading audio.');
      scheduleStatsRefresh();
      return;
    }
    if (action === 'pause') { pauseJob(); return; }
    if (action === 'resume') { resumeJob(); return; }
    if (action === 'cancel') { cancelJob(); return; }
    if (action === 'retry') { retryJob(); return; }
    if (action === 'delete-chapter') {
      await deleteChapterAudio(dialogBookId, Number(id));
      scheduleStatsRefresh();
      return;
    }
    if (action === 'play-narrator') {
      var parts = String(id || '').split('|');
      var targetVoice = parts[0] || '';
      var targetKbps = Number(parts[1]) || 64;
      var targetSpeed = Number(parts[2]) || 1;
      var targetBookId = dialogBookId;
      applyNarratorSelection(targetVoice, targetKbps, targetSpeed);
      closeStorage();
      if (targetBookId && typeof playFromCharacter === 'function') {
        var pos = value.player === targetBookId && Number.isFinite(value.playerCharacter) ? value.playerCharacter : 0;
        playFromCharacter(targetBookId, pos);
      }
      return;
    }
    if (action === 'resume-narrator') {
      var rParts = String(id || '').split('|');
      var rVoice = rParts[0] || '';
      var rKbps = Number(rParts[1]) || 64;
      var rSpeed = Number(rParts[2]) || 1;
      applyNarratorSelection(rVoice, rKbps, rSpeed);
      await start({ bookId: dialogBookId, voice: rVoice, quality: rKbps, speed: rSpeed, resume: true });
      scheduleStatsRefresh();
      return;
    }
    if (action === 'delete-narrator') {
      var dParts = String(id || '').split('|');
      var dName = voiceNameFor(dParts[0]);
      var okNarrator = true;
      try { okNarrator = typeof window.confirm === 'function' ? window.confirm('Delete downloaded ' + dName + ' recording for this book? Other narrators and your book stay.') : true; } catch (ignore) { okNarrator = true; }
      if (!okNarrator) return;
      await deleteNarratorAudio(dialogBookId, id);
      announce('Deleted ' + dName + ' recording. Your book and other narrators are safe.');
      scheduleStatsRefresh();
      return;
    }
    if (action === 'open-book') {
      showStorageBook(id);
      return;
    }
    if (action === 'delete-other-book') {
      var otherBook = bookById(id);
      var okOther = true;
      try { okOther = typeof window.confirm === 'function' ? window.confirm('Delete downloaded audio for "' + (otherBook ? otherBook.title : 'this removed book') + '"? Your book, bookmarks and reading progress stay.') : true; } catch (ignore) { okOther = true; }
      if (!okOther) return;
      var acct = ownerId();
      await deleteBookAudio(id);
      if (acct !== ownerId()) return;
      announce('Downloaded audio deleted. Your book and reading progress are safe.');
      scheduleStatsRefresh();
      return;
    }
    if (action === 'delete-book') {
      var book = bookById(dialogBookId);
      var ok = true;
      try { ok = typeof window.confirm === 'function' ? window.confirm('Delete downloaded audio for "' + (book ? book.title : 'this book') + '"? Your book, bookmarks and reading progress stay.') : true; } catch (ignore) { ok = true; }
      if (!ok) return;
      var account = ownerId();
      await deleteBookAudio(dialogBookId);
      if (account !== ownerId()) return;
      announce('Downloaded audio deleted. Your book and reading progress are safe.');
      scheduleStatsRefresh();
    }
  }

  // ---- Startup, events and public API -------------------------------------
  window.addEventListener('echo:audiobook-cleared', function () {
    jobToken++;
    activeJob = null;
    clearSavedJob();
    emit();
    scheduleStatsRefresh();
  });
  document.addEventListener('click', function (event) {
    if (!event.target || typeof event.target.closest !== 'function') return;
    var indicator = event.target.closest('[data-audiobook-indicator]');
    if (!indicator) return;
    event.preventDefault();
    var id = activeJob && activeJob.bookId;
    if (!id && typeof activeBook !== 'undefined' && activeBook && activeBook.id) id = activeBook.id;
    if (!id && app() && app().player) id = app().player;
    openStorage(id, indicator);
  });
  document.addEventListener('change', function (event) {
    var target = event && event.target;
    if (!target || !['reader-voice', 'voice-setting', 'reader-speed'].includes(target.id)) return;
    syncOwner();
    if (dialog && dialog.open) {
      panelStats = null;
      renderPanel();
      scheduleStatsRefresh();
    }
  });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) maybeResume(); });

  function observeReader() {
    mountIndicator();
    var content = document.querySelector('#reader-content');
    if (content && typeof MutationObserver === 'function') {
      new MutationObserver(function () { mountIndicator(); }).observe(content, { childList: true, subtree: true });
    }
    var shell = document.querySelector('.app-shell');
    if (shell && typeof MutationObserver === 'function') {
      new MutationObserver(function () { syncOwner(); if (!shell.hidden) maybeResume(); }).observe(shell, { attributes: true, attributeFilter: ['hidden'] });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', observeReader);
  else observeReader();
  setTimeout(maybeResume, 1500);

  var switchDialog = null;
  function showNarratorSwitchDialog(book, existing, newVoice) {
    if (switchDialog && switchDialog.open) switchDialog.close();
    if (!switchDialog) {
      switchDialog = document.createElement('dialog');
      switchDialog.className = 'audiobook-dialog audiobook-switch-dialog';
      switchDialog.setAttribute('aria-labelledby', 'ab-switch-title');
      document.body.appendChild(switchDialog);
    }
    var newName = voiceNameFor(newVoice);
    var newAccent = voiceAccentFor(newVoice);
    var plan = buildPlan(book);
    var quality = window.EchoAudioCodec ? window.EchoAudioCodec.getQuality() : 64;
    var est = window.EchoAudioCodec && plan ? window.EchoAudioCodec.estimateBytes(plan.durationSeconds, quality) : 0;
    switchDialog.innerHTML = '<div class="audiobook-sheet audiobook-switch-sheet">' +
      '<header class="audiobook-head"><div><span class="eyebrow">NARRATOR RECORDING</span><h2 id="ab-switch-title">Downloaded audio uses ' + esc(existing.name) + '</h2></div>' +
      '<button type="button" class="audiobook-close" data-sw-choice="cancel" aria-label="Cancel">' + icon('close', 18) + '</button></header>' +
      '<div class="audiobook-scroll">' +
      '<p class="audiobook-switch-copy"><strong>' + esc(book.title) + '</strong> already has a downloaded recording using <strong>' + esc(existing.name + ' (' + existing.accent + ')') + '</strong> (' + esc(existing.ready + ' of ' + existing.total + ' passages · ' + formatKbps(existing.kbps) + ' · ' + formatBytes(existing.bytes)) + ').</p>' +
      '<p class="audiobook-note">Your ' + esc(existing.name) + ' recording will be kept safely. Generating ' + esc(newName + ' (' + newAccent + ')') + ' uses ~' + esc(formatBytes(est)) + ' additional storage.</p>' +
      '<div class="audiobook-switch-actions">' +
      '<button type="button" class="audiobook-button is-primary" data-sw-choice="use-existing">Continue listening to ' + esc(existing.name) + '</button>' +
      '<button type="button" class="audiobook-button" data-sw-choice="generate-new">Generate narration using ' + esc(newName) + '</button>' +
      '<button type="button" class="audiobook-button" data-sw-choice="cancel">Cancel and return to ' + esc(existing.name) + '</button>' +
      '</div></div></div>';
    switchDialog.onclick = function (event) {
      if (event.target === switchDialog) {
        applyNarratorSelection(existing.voice, existing.kbps, existing.speed);
        switchDialog.close();
        return;
      }
      var btn = event.target.closest && event.target.closest('[data-sw-choice]');
      if (!btn) return;
      var choice = btn.dataset.swChoice;
      switchDialog.close();
      if (choice === 'use-existing' || choice === 'cancel') {
        applyNarratorSelection(existing.voice, existing.kbps, existing.speed);
        if (choice === 'use-existing' && typeof playFromCharacter === 'function') {
          var v = app();
          var pos = v && v.player === book.id && Number.isFinite(v.playerCharacter) ? v.playerCharacter : 0;
          playFromCharacter(book.id, pos);
        }
      } else if (choice === 'generate-new') {
        start({ bookId: book.id, voice: newVoice, chapters: null });
      }
    };
    switchDialog.showModal();
  }

  async function checkNarratorSwitch(bookId, fromVoice, toVoice) {
    syncOwner();
    if (!bookId || !toVoice || fromVoice === toVoice || !/^kokoro:/.test(toVoice)) return false;
    var book = bookById(bookId);
    if (!book) return false;
    var stats = await collectStats(bookId);
    if (!stats || stats.readyChunks > 0) return false;
    var existing = (stats.otherNarratorVersions || []).find(function (v) { return v.voice === fromVoice && v.bytes > 0; }) || (stats.otherNarratorVersions || [])[0];
    if (!existing) return false;
    showNarratorSwitchDialog(book, existing, toVoice);
    return true;
  }

  var offlineMap = new Map();
  var offlineMapOwner = '';
  var offlineScanSerial = 0;

  async function refreshOfflineMap() {
    var acct = ownerId();
    var serial = ++offlineScanSerial;
    var next = new Map();
    try {
      var cache = await openCache();
      if (cache) {
        var entries = await readCacheInfo(cache);
        if (acct !== ownerId() || serial !== offlineScanSerial) return offlineMap;
        var byBook = new Map();
        entries.forEach(function (entry) {
          if (!entry.bookId || !entry.bytes) return;
          var list = byBook.get(entry.bookId) || [];
          list.push(entry);
          byBook.set(entry.bookId, list);
        });
        var value = app();
        var books = value && Array.isArray(value.books) ? value.books : [];
        for (var b = 0; b < books.length; b++) {
          var book = books[b];
          var list = byBook.get(book.id);
          if (!list || !list.length) continue;
          var plan = buildPlan(book);
          if (!plan || !plan.chunks.length) continue;
          var groups = new Map();
          list.forEach(function (entry) {
            var voice = entry.voice || '';
            var kbps = Number(entry.kbps) || 64;
            var speed = Number(entry.speed) || 1;
            var id = voice + '|' + kbps + '|' + speed;
            var g = groups.get(id) || { voice: voice, kbps: kbps, speed: speed, urls: new Set(), bytes: 0 };
            g.urls.add(entry.url);
            g.bytes += entry.bytes;
            groups.set(id, g);
          });
          var best = null;
          for (var g of groups.values()) {
            var keys = keysForPlan(plan, g.voice, g.speed, g.kbps) || [];
            var verified = 0;
            for (var i = 0; i < keys.length; i++) {
              if (g.urls.has(keys[i]) && await window.echoKokoro.verifiedClip(cache, keys[i])) verified++;
            }
            if (acct !== ownerId() || serial !== offlineScanSerial) return offlineMap;
            if (!verified) continue;
            var candidate = {
              bookId: book.id,
              voice: g.voice,
              name: voiceNameFor(g.voice),
              verified: verified,
              total: plan.chunks.length,
              full: verified === plan.chunks.length,
              bytes: g.bytes,
              percent: Math.min(100, Math.floor(verified / plan.chunks.length * 100))
            };
            if (!best || (candidate.full && !best.full) || (candidate.full === best.full && candidate.verified > best.verified)) {
              best = candidate;
            }
          }
          if (best) next.set(book.id, best);
        }
      }
    } catch (ignore) {}
    if (acct !== ownerId() || serial !== offlineScanSerial) return offlineMap;
    offlineMap = next;
    offlineMapOwner = acct;
    applyOfflineBadges();
    return offlineMap;
  }

  function offlineStatus(bookId) {
    if (offlineMapOwner !== ownerId()) return null;
    return offlineMap.get(bookId) || null;
  }

  function applyOfflineBadges() {
    var cards = document.querySelectorAll('.book-card[data-open]');
    Array.prototype.forEach.call(cards, function (el) {
      var id = el.dataset.open;
      var info = offlineStatus(id);
      var existing = el.querySelector('.book-offline-note');
      if (!info) {
        if (existing) existing.remove();
        return;
      }
      var label = info.full
        ? 'Offline · ' + info.name
        : 'Partial · ' + info.percent + '% · ' + info.name;
      if (!existing) {
        existing = document.createElement('div');
        existing.className = 'book-offline-note';
        var prog = el.querySelector('.progress');
        if (prog && prog.parentNode === el) el.insertBefore(existing, prog);
        else el.appendChild(existing);
      }
      existing.textContent = label;
      existing.classList.toggle('is-full', Boolean(info.full));
      existing.setAttribute('aria-label', info.full
        ? 'Fully downloaded offline with ' + info.name
        : info.percent + ' percent downloaded offline with ' + info.name);
    });
  }

  window.echoAudiobook = {
    openStorage: openStorage,
    closeStorage: closeStorage,
    checkNarratorSwitch: checkNarratorSwitch,
    offlineStatus: offlineStatus,
    refreshOfflineMap: refreshOfflineMap,
    applyOfflineBadges: applyOfflineBadges,
    start: start,
    pause: pauseJob,
    resume: resumeJob,
    cancel: cancelJob,
    retry: retryJob,
    deleteBookAudio: deleteBookAudio,
    deleteChapterAudio: deleteChapterAudio,
    buildPlan: buildPlan,
    collectStats: collectStats,
    deleteNarratorAudio: deleteNarratorAudio,
    formatBytes: formatBytes,
    formatDuration: formatDuration,
    chapterPercent: chapterPercent,
    jobPercent: jobPercent,
    currentJob: function () { syncOwner(); return activeJob; },
    refresh: function () { emit(); scheduleStatsRefresh(); }
  };
})();
