/* Small visual feedback only. Narration, navigation and saved positions stay independent. */
(function () {
  'use strict';

  var players = new WeakMap();
  var pages = new WeakMap();
  var effects = new Set();
  var importNotice = null;
  var importTimer = null;
  var speaking = null;
  var preference = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

  function reducedMotion() { return Boolean(preference && preference.matches); }
  function visibleDocument() { return document.visibilityState !== 'hidden'; }
  function canAnimate(element) {
    if (!element || element.isConnected === false || reducedMotion() || !visibleDocument() || typeof element.animate !== 'function') return false;
    try {
      var rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.right > 0 && rect.top < window.innerHeight && rect.left < window.innerWidth;
    } catch (ignore) { return false; }
  }
  function effect(element, frames, duration, done) {
    if (!canAnimate(element)) { if (done) done(); return null; }
    var animation;
    var timer;
    var settled = false;
    var control = { finish: finish };
    function finish() {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      effects.delete(control);
      if (animation) {
        animation.onfinish = null;
        animation.oncancel = null;
        try { animation.cancel(); } catch (ignore) {}
      }
      if (done) done();
    }
    try {
      animation = element.animate(frames, { duration: duration, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'none' });
      effects.add(control);
      animation.onfinish = finish;
      animation.oncancel = finish;
      if (animation.finished && typeof animation.finished.catch === 'function') animation.finished.catch(function () {});
      // Finishing the visual must never depend on a browser animation event.
      timer = setTimeout(finish, duration + 80);
      return control;
    } catch (ignore) { finish(); return null; }
  }
  function finishEffects() { Array.from(effects).forEach(function (active) { active.finish(); }); }
  function playerState(element) {
    var record = players.get(element);
    if (!record) {
      record = { shown: false, exiting: false, version: 0, effect: null, locked: null, bookId: null };
      players.set(element, record);
    }
    return record;
  }
  function unlockPlayer(element, record) {
    if (!record.locked) return;
    if ('inert' in element) element.inert = record.locked.inert;
    element.style.pointerEvents = record.locked.pointerEvents;
    if (record.locked.ariaHidden === null) element.removeAttribute('aria-hidden');
    else element.setAttribute('aria-hidden', record.locked.ariaHidden);
    record.locked = null;
  }
  function lockPlayer(element, record) {
    if (record.locked) return;
    // Stop may be the focused control. Move focus before hiding its accessibility
    // subtree, including on older WebViews that do not support inert.
    if (document.activeElement && typeof element.contains === 'function' && element.contains(document.activeElement)) {
      var view = document.querySelector('#view');
      if (view && typeof view.focus === 'function') view.focus({ preventScroll: true });
      else if (typeof document.activeElement.blur === 'function') document.activeElement.blur();
    }
    record.locked = { inert: 'inert' in element ? element.inert : false, pointerEvents: element.style.pointerEvents, ariaHidden: element.getAttribute('aria-hidden') };
    if ('inert' in element) element.inert = true;
    element.style.pointerEvents = 'none';
    element.setAttribute('aria-hidden', 'true');
  }
  function waveActivity(element) {
    if (!element) return;
    var active = typeof playbackActive !== 'undefined' && playbackActive && !(typeof playbackPaused !== 'undefined' && playbackPaused);
    var currentBook = typeof state === 'object' && state ? state.player : null;
    var generation = typeof playbackGeneration === 'number' ? playbackGeneration : 0;
    element.dataset.motionPlaying = String(Boolean(active && visibleDocument() && speaking && speaking.active && speaking.bookId === currentBook && speaking.generation === generation));
  }
  // Seed once. CSS handles motion between irregular speech events.
  function addWave(element) {
    var visual = element.querySelector('.narration-visual');
    if (visual && !visual.children.length) {
      visual.innerHTML = '<i></i>'.repeat(96);
      Array.from(visual.children).forEach(function (bar, i) {
        var strength = Math.abs(Math.sin(i * .17) * Math.cos(i * .063));
        bar.style.height = (18 + 82 * strength * (.52 + .48 * Math.abs(Math.sin(i * 2.3)))) + '%';
        bar.style.setProperty('--beat', (540 + i * 83 % 420) + 'ms');
        bar.style.animationDelay = -(i * 127 % 830) + 'ms';
        bar.style.setProperty('--wave-x', (100 * i / (visual.children.length - 1)) + '%');
      });

    }
    var label = element.querySelector('.player-eyebrow');
    if (!label || label.querySelector('.reader-player-wave')) return;
    var wave = document.createElement('span');
    wave.className = 'reader-player-wave';
    wave.setAttribute('aria-hidden', 'true');
    for (var index = 0; index < 5; index++) wave.appendChild(document.createElement('i'));
    label.insertBefore(wave, label.firstChild);
  }
  function showPlayer(element, bookId) {
    if (!element) return;
    var record = playerState(element);
    var entering = !record.shown || record.exiting;
    var version = ++record.version;
    if (record.effect) { record.effect.finish(); record.effect = null; }
    unlockPlayer(element, record);
    element.hidden = false;
    record.shown = true;
    record.exiting = false;
    record.bookId = bookId;
    addWave(element);
    waveActivity(element);
    if (entering) record.effect = effect(element, [{ opacity: 0 }, { opacity: 1 }], 240, function () { if (record.version === version) record.effect = null; });
  }
  function hidePlayer(element) {
    if (!element) return;
    var record = playerState(element);
    if (record.exiting) return;
    var version = ++record.version;
    if (record.effect) { record.effect.finish(); record.effect = null; }
    element.dataset.motionPlaying = 'false';
    if (!record.shown || element.hidden || !canAnimate(element)) {
      element.hidden = true;
      record.shown = false;
      record.exiting = false;
      unlockPlayer(element, record);
      return;
    }
    record.exiting = true;
    lockPlayer(element, record);
    record.effect = effect(element, [{ opacity: 1 }, { opacity: 0 }], 100, function () {
      if (record.version !== version) return;
      element.hidden = true;
      record.shown = false;
      record.exiting = false;
      record.effect = null;
      unlockPlayer(element, record);
    });
  }
  function pageChanged(copy) {
    if (!copy) return;
    var previous = pages.get(copy);
    if (previous) previous.finish();
    // Only opacity changes. Text never slides, scales or interrupts word selection.
    var animation = effect(copy, [{ opacity: .72 }, { opacity: 1 }], 140, function () { pages.delete(copy); });
    if (animation) pages.set(copy, animation);
  }
  function removeImportNotice(animate) {
    clearTimeout(importTimer);
    importTimer = null;
    var notice = importNotice;
    importNotice = null;
    if (!notice) return;
    if (animate) effect(notice, [{ opacity: 1 }, { opacity: 0 }], 100, function () { notice.remove(); });
    else notice.remove();
  }
  function importSucceeded(count) {
    var total = Math.max(0, Math.floor(Number(count) || 0));
    if (!total || !document.body || !visibleDocument()) return;
    removeImportNotice(false);
    var notice = document.createElement('div');
    notice.className = 'reader-import-success';
    // The regular toast already announces the import result. This check is decorative.
    notice.setAttribute('aria-hidden', 'true');
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', 'reader-import-success-check');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    var check = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    check.setAttribute('points', '5 12 10 17 20 7');
    svg.appendChild(check);
    var text = document.createElement('span');
    text.className = 'reader-import-success-text';
    text.textContent = total === 1 ? 'Book added' : total + ' books added';
    notice.appendChild(svg);
    notice.appendChild(text);
    document.body.appendChild(notice);
    importNotice = notice;
    importTimer = setTimeout(function () { removeImportNotice(true); }, 1600);
  }

  window.readerMotion = Object.freeze({ showPlayer: showPlayer, hidePlayer: hidePlayer, pageChanged: pageChanged, importSucceeded: importSucceeded });
  window.addEventListener('echo:narration-position', function (event) {
    if (!event.detail) return;
    var source = event.detail.source;
    var audible = ['chunk', 'boundary', 'cloud-audio', 'estimated'].includes(source);
    var silent = ['seek', 'chunk-end', 'end'].includes(source);
    if (audible || silent) speaking = { bookId: event.detail.bookId, generation: typeof playbackGeneration === 'number' ? playbackGeneration : 0, active: audible };
    waveActivity(document.querySelector('#player'));
  });
  function visibilityChanged() {
    if (document.body) document.body.classList.toggle('reader-motion-background', !visibleDocument());
    if (!visibleDocument()) { finishEffects(); removeImportNotice(false); }
    waveActivity(document.querySelector('#player'));
  }
  document.addEventListener('visibilitychange', visibilityChanged);
  if (preference) {
    var changed = function () { if (reducedMotion()) finishEffects(); };
    if (typeof preference.addEventListener === 'function') preference.addEventListener('change', changed);
    else if (typeof preference.addListener === 'function') preference.addListener(changed);
  }
  visibilityChanged();
})();
