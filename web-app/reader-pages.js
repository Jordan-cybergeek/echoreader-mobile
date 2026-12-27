/* Reading pages follow narration; each word can start playback at its exact text offset. */
(function () {
  'use strict';

  function normalizeText(value) { return String(value == null ? '' : value).replace(/\r\n?/g, '\n').trim(); }
  function paginateText(value, requestedSize) {
    var text = normalizeText(value);
    var target = Math.max(800, Math.min(4000, Number(requestedSize) || 1600));
    var pages = [];
    var start = 0;
    while (start < text.length) {
      if (text.length - start <= target * 1.15) { pages.push(text.slice(start)); break; }
      var end = Math.min(text.length, start + target);
      var minimum = start + Math.floor(target * 0.55);
      var paragraph = text.lastIndexOf('\n\n', end - 2);
      var cut = paragraph >= minimum ? paragraph + 2 : -1;
      if (cut < 0) {
        var segment = text.slice(minimum, end);
        var sentence = /[.!?…]["'”’)]?(?:\s+|$)/gu;
        var match;
        while ((match = sentence.exec(segment))) cut = minimum + match.index + match[0].length;
      }
      if (cut < 0) {
        var whitespace = Math.max(text.lastIndexOf(' ', end), text.lastIndexOf('\n', end));
        cut = whitespace >= minimum ? whitespace + 1 : end;
      }
      var previous = text.charCodeAt(cut - 1);
      var next = text.charCodeAt(cut);
      if (previous >= 0xD800 && previous <= 0xDBFF && next >= 0xDC00 && next <= 0xDFFF) cut--;
      if (cut <= start) cut = Math.min(text.length, start + target);
      pages.push(text.slice(start, cut));
      start = cut;
    }
    return pages;
  }

  function pageStarts(pages) {
    var length = 0;
    return pages.map(function (page) { var start = length; length += page.length; return start; });
  }
  function pageAt(pages, offset) {
    if (!pages.length) return -1;
    var at = Math.max(0, Number(offset) || 0);
    var end = 0;
    for (var i = 0; i < pages.length; i++) { end += pages[i].length; if (at < end) return i; }
    return pages.length - 1;
  }
  function wordRanges(text, baseOffset) {
    var source = String(text == null ? '' : text), base = Number(baseOffset) || 0, result = [];
    if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
      try {
        var segments = new Intl.Segmenter(undefined, { granularity: 'word' }).segment(source);
        for (var segment of segments) {
          if (segment.isWordLike) result.push({ start: base + segment.index, end: base + segment.index + segment.segment.length, text: segment.segment });
        }
        return result;
      } catch (ignore) {}
    }
    var words = /[\p{L}\p{M}\p{N}]+(?:[’'\-][\p{L}\p{M}\p{N}]+)*/gu, match;
    while ((match = words.exec(source))) result.push({ start: base + match.index, end: base + match.index + match[0].length, text: match[0] });
    return result;
  }

  window.EchoReaderPages = Object.freeze({ paginate: paginateText, pageAt: pageAt, wordRanges: wordRanges });
  var originalOpenReader = window.openReader;
  if (typeof originalOpenReader !== 'function') return;
  var active = null;

  function appState() { return typeof state === 'object' && state ? state : null; }
  function icon(name) { return typeof uiIcon === 'function' ? uiIcon(name, 18) : ''; }
  function soundEnabled() { var value = appState(); return !value || value.pageSound !== false; }
  function followsNarration() { var value = appState(); return !value || value.followNarration !== false; }
  function saveReadingState() { if (typeof save === 'function') save(); }
  function positions() {
    var value = appState();
    return value && value.readerPositions && typeof value.readerPositions === 'object' && !Array.isArray(value.readerPositions) ? value.readerPositions : {};
  }
  function stopPageSound() { if (typeof stopUiSound === 'function') stopUiSound('page'); }
  function updateSwitches() {
    if (!active) return;
    [[active.sound, soundEnabled()], [active.follow, followsNarration()]].forEach(function (entry) {
      entry[0].setAttribute('aria-checked', String(entry[1]));
      entry[0].querySelector('[data-reader-switch-state]').textContent = entry[1] ? 'On' : 'Off';
    });
    active.hint.textContent = followsNarration() ? 'Tap a word to listen from there. Pages follow the voice automatically.' : 'Automatic page following is off. Turn it on to return to the narration.';
  }
  function setRovingWord(word, focus) {
    if (!active || !word) return;
    active.words.forEach(function (element) { element.tabIndex = element === word ? 0 : -1; });
    if (focus) word.focus({ preventScroll: true });
  }
  function highlightWord(offset, reveal) {
    if (!active) return;
    var found = null;
    active.words.forEach(function (word) {
      var start = Number(word.dataset.readerWord), end = Number(word.dataset.readerWordEnd);
      var current = offset >= start && offset < end;
      word.classList.toggle('is-narrating', current);
      if (current) found = word;
    });
    if (!found) return;
    var focused = document.activeElement;
    if (!focused || !active.copy.contains(focused)) setRovingWord(found, false);
    if (reveal) {
      var wordRect = found.getBoundingClientRect(), articleRect = active.article.getBoundingClientRect();
      if (wordRect.top < articleRect.top + 12 || wordRect.bottom > articleRect.bottom - 12) found.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' });
    }
  }
  function renderWords() {
    var text = active.pages[active.index], base = active.starts[active.index], previous = 0;
    var fragment = document.createDocumentFragment();
    active.words = [];
    wordRanges(text, base).forEach(function (range) {
      var localStart = range.start - base, localEnd = range.end - base;
      if (localStart > previous) fragment.appendChild(document.createTextNode(text.slice(previous, localStart)));
      var word = document.createElement('span');
      word.className = 'reader-word';
      word.dataset.readerWord = String(range.start);
      word.dataset.readerWordEnd = String(range.end);
      word.setAttribute('role', 'button');
      word.setAttribute('aria-label', 'Read from ' + range.text);
      word.tabIndex = active.words.length ? -1 : 0;
      word.textContent = range.text;
      active.words.push(word);
      fragment.appendChild(word);
      previous = localEnd;
    });
    if (previous < text.length) fragment.appendChild(document.createTextNode(text.slice(previous)));
    active.copy.replaceChildren(fragment);
  }
  function updatePage() {
    if (!active) return;
    renderWords();
    active.count.textContent = 'Page ' + (active.index + 1) + ' of ' + active.pages.length;
    active.progress.value = active.index + 1;
    active.previous.disabled = active.index === 0;
    active.next.disabled = active.index >= active.pages.length - 1;
    active.article.scrollTop = 0;
    updateSwitches();
    var value = appState();
    if (value && value.player === active.book.id && Number.isFinite(value.playerCharacter)) highlightWord(Number(value.playerCharacter), followsNarration());
  }
  function showPage(index, manual, silent) {
    if (!active || !active.dialog.open) return false;
    var next = Math.max(0, Math.min(active.pages.length - 1, index));
    if (next === active.index) return false;
    var advancing = next > active.index;
    active.index = next;
    var value = appState();
    if (value) {
      value.readerPositions = Object.assign({}, positions(), { [active.book.id]: next });
      if (manual) value.followNarration = false;
      if (advancing) active.book.progress = Math.max(Number(active.book.progress) || 0, Math.min(99, Math.floor(active.starts[next] / Math.max(1, active.pages.join('').length) * 100)));
      saveReadingState();
    }
    updatePage();
    if (window.readerMotion && typeof window.readerMotion.pageChanged === 'function') window.readerMotion.pageChanged(active.copy, advancing ? 1 : -1);
    if (!silent && advancing && soundEnabled() && typeof playUiSound === 'function') playUiSound('page');
    return true;
  }
  function listenFromWord(word) {
    if (!active || typeof playFromCharacter !== 'function') return;
    var value = appState();
    if (value) value.followNarration = true;
    updateSwitches();
    setRovingWord(word, false);
    playFromCharacter(active.book.id, Number(word.dataset.readerWord));
  }

  window.openReader = function (id) {
    var book = appState()?.books?.find(item => item.id === id);
    var dialog = document.querySelector('#reader-dialog');
    var content = document.querySelector('#reader-content');
    if (!book || !dialog || !content || typeof cover !== 'function') return displayPages(id);
    active = null;
    stopPageSound();
    dialog.classList.add('reader-paged');
    content.classList.remove('reader-pagination-active');
    content.innerHTML = '<div class="book-opening"><div role="status"><div class="opening-art">' + cover(book) + '</div>' +
      '<strong>' + esc(book.title) + '</strong>' + photoCredit(book) + '<div class="opening-pulse" aria-hidden="true">' +
      [5,9,17,11,22,14,8,16,24,13,7,12,18,9,5].map((h,i) =>
        '<i style="height:' + h + 'px;--index:' + i + '"></i>').join('') +
      '</div><span>Opening book…</span></div>' +
      '<button class="btn small" data-close-reader>Cancel</button></div>';
    var opening = content.firstElementChild;
    if (!dialog.open) dialog.showModal();
    // Let the browser paint the cover before preparing the pages.
    requestAnimationFrame(function () {
      if (!dialog.open || content.firstElementChild !== opening) return;
      var motion = opening.getAnimations?.({subtree:true}).find(a => a.animationName === 'book-arrival');
      if (motion) motion.finished.then(finish, finish);
      else requestAnimationFrame(finish);
    });
    function finish() {
      if (!dialog.open || content.firstElementChild !== opening) return;
      if (!appState()?.books?.includes(book)) { dialog.close(); return; }
      displayPages(id);
      content.querySelector('[data-close-reader]')?.focus({preventScroll:true});
    }
  };

  function displayPages(id) {
    originalOpenReader(id, true);
    var value = appState();
    var book = value && Array.isArray(value.books) ? value.books.find(function (item) { return item.id === id; }) : null;
    var dialog = document.querySelector('#reader-dialog');
    var content = document.querySelector('#reader-content');
    var article = content && content.querySelector('.reader-body');
    if (!book || !dialog || !content || !article) { active = null; return; }
    stopPageSound();
    dialog.classList.remove('reader-paged');
    content.classList.remove('reader-pagination-active');
    var pages = paginateText(typeof book.text === 'string' ? book.text : '');
    if (!pages.length) { active = null; return; }
    var saved = Number(positions()[book.id]);
    var index = Number.isFinite(saved) ? Math.max(0, Math.min(pages.length - 1, Math.floor(saved))) : 0;
    if (value.player === id && followsNarration() && Number.isFinite(value.playerCharacter)) index = pageAt(pages, value.playerCharacter);
    var copy = document.createElement('div');
    copy.className = 'reader-page-copy';
    article.replaceChildren(copy);
    article.setAttribute('tabindex', '0');
    article.setAttribute('aria-label', 'Book text');
    article.setAttribute('aria-describedby', 'reader-follow-hint');
    var footer = document.createElement('footer');
    footer.className = 'reader-page-footer';
    footer.setAttribute('aria-label', 'Reading page controls');
    footer.innerHTML =
      '<div class="reader-page-summary"><div><span class="reader-page-counter" data-reader-page-count aria-live="polite" aria-atomic="true"></span><span class="reader-page-type">Reading pages · fitted to your screen</span></div><div class="reader-page-toggles">' +
      '<button type="button" class="reader-sound-switch reader-follow-switch" data-reader-follow role="switch" aria-label="Follow narration"><span class="reader-sound-label">Follow voice <b data-reader-switch-state></b></span><span class="reader-switch-track" aria-hidden="true"><i></i></span></button>' +
      '<button type="button" class="reader-sound-switch" data-reader-page-sound role="switch" aria-label="Page-turn sound"><span class="reader-sound-label">Page sound <b data-reader-switch-state></b></span><span class="reader-switch-track" aria-hidden="true"><i></i></span></button></div></div>' +
      '<p class="reader-page-hint" id="reader-follow-hint" data-reader-follow-hint></p>' +
      '<progress class="reader-page-progress" data-reader-page-progress aria-label="Reading position" max="' + pages.length + '" value="' + (index + 1) + '"></progress>' +
      '<div class="reader-page-navigation"><button type="button" class="reader-page-button" data-reading-page="previous">' + icon('chevronLeft') + '<span>Previous</span></button>' +
      '<span class="reader-page-shortcut">Arrow keys turn pages; on a word, move between words</span>' +
      '<button type="button" class="reader-page-button is-next" data-reading-page="next"><span>Next page</span>' + icon('chevronRight') + '</button></div>';
    content.appendChild(footer);
    dialog.classList.add('reader-paged');
    content.classList.add('reader-pagination-active');
    active = {
      book: book, dialog: dialog, article: article, copy: copy, pages: pages, starts: pageStarts(pages), index: index, words: [],
      count: footer.querySelector('[data-reader-page-count]'), progress: footer.querySelector('[data-reader-page-progress]'),
      previous: footer.querySelector('[data-reading-page="previous"]'), next: footer.querySelector('[data-reading-page="next"]'),
      sound: footer.querySelector('[data-reader-page-sound]'), follow: footer.querySelector('[data-reader-follow]'), hint: footer.querySelector('[data-reader-follow-hint]')
    };
    updatePage();
  };

  window.addEventListener('echo:narration-position', function (event) {
    if (!active || !active.dialog.open || !event.detail || event.detail.bookId !== active.book.id) return;
    var offset = Math.max(0, Number(event.detail.offset) || 0);
    var source = event.detail.source;
    if (source === 'seek') stopPageSound();
    if (followsNarration()) showPage(pageAt(active.pages, offset), false, source === 'seek' || source === 'snapshot');
    highlightWord(offset, followsNarration());
  });
  document.addEventListener('click', function (event) {
    var target = event.target && event.target.closest ? event.target.closest('[data-reader-word], [data-reading-page], [data-reader-page-sound], [data-reader-follow]') : null;
    if (!target || !active || !active.dialog.open || !active.dialog.contains(target)) return;
    if (target.hasAttribute('data-reader-word')) { listenFromWord(target); return; }
    var value = appState();
    if (target.hasAttribute('data-reader-follow')) {
      if (!value) return;
      value.followNarration = !followsNarration();
      if (value.followNarration && value.player === active.book.id) showPage(pageAt(active.pages, value.playerCharacter), false);
      updateSwitches(); saveReadingState(); return;
    }
    if (target.hasAttribute('data-reader-page-sound')) {
      if (!value) return;
      value.pageSound = !soundEnabled();
      if (!value.pageSound) stopPageSound();
      updateSwitches(); saveReadingState(); return;
    }
    showPage(active.index + (target.dataset.readingPage === 'next' ? 1 : -1), true);
  });
  document.addEventListener('focusin', function (event) {
    var word = event.target && event.target.closest ? event.target.closest('[data-reader-word]') : null;
    if (word && active && active.copy.contains(word)) setRovingWord(word, false);
  });
  document.addEventListener('keydown', function (event) {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !active || !active.dialog.open) return;
    var target = event.target, word = target && target.closest ? target.closest('[data-reader-word]') : null;
    if (word && active.copy.contains(word)) {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); listenFromWord(word); return; }
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault();
        var next = active.words.indexOf(word) + (event.key === 'ArrowRight' ? 1 : -1);
        if (next >= 0 && next < active.words.length) setRovingWord(active.words[next], true);
        return;
      }
    }
    if (target && target.closest && target.closest('input, select, textarea, button, a, [contenteditable="true"]')) return;
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    showPage(active.index + (event.key === 'ArrowRight' ? 1 : -1), true);
  });
  var readerDialog = document.querySelector('#reader-dialog');
  if (readerDialog) readerDialog.addEventListener('close', function () { stopPageSound(); active = null; });
  window.addEventListener('pagehide', stopPageSound);
})();
