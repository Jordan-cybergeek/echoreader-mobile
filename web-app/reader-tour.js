/* A short, dismissible first-use guide. No narration or account requests are made. */
(function () {
  'use strict';

  var STORAGE_PREFIX = 'echo-reader-first-guide-v1:';
  var active = null;
  var startTimer = null;
  var layoutFrame = null;
  var steps = [
    {
      route: 'books', target: '[data-import]', fallback: '[data-nav="books"]',
      title: 'Bring your books with you',
      copy: 'Tap Import to add a book from your device. Your Library is your own collection, ready to read or hear.'
    },
    {
      route: 'you', target: '#voice-setting', fallback: '[data-nav="you"]',
      title: 'Find your reading voice',
      copy: 'Choose Reading voice here. You can also adjust speech speed just above it. Available voices depend on your device and plan.'
    },
    {
      route: 'books', target: '[data-open], [data-read]', fallback: '[data-nav="books"]',
      title: 'Pick up from any word',
      copy: 'Open a book, then tap a word in the reader to start narration from that point. The reading pages follow the narration automatically.'
    },
    {
      route: 'home', target: '#player:not([hidden])', fallback: '[data-nav="home"]',
      title: 'Keep your story playing',
      copy: 'Done closes the reader while narration keeps playing as you browse. Use the player to pause, skip or return to the book. Stop closes playback.'
    }
  ];

  function value() { return typeof state === 'object' && state ? state : null; }
  function identity() {
    if (document.body.classList.contains('design-preview')) return 'preview';
    return typeof currentUser === 'object' && currentUser && currentUser.id != null ? 'user-' + String(currentUser.id) : 'browser';
  }
  function storage() { return document.body.classList.contains('design-preview') ? sessionStorage : localStorage; }
  function dismissed() {
    if (value() && value().tutorialDismissed === true) return true;
    try { return storage().getItem(STORAGE_PREFIX + identity()) === 'dismissed'; } catch (ignore) { return false; }
  }
  function appIsReady() {
    var shell = document.querySelector('.app-shell');
    var auth = document.querySelector('#auth-view');
    var page = typeof route === 'function' ? route() : '';
    return Boolean(shell && !shell.hidden && (!auth || auth.hidden) && page !== 'admin' && !/^(verify|reset|recover|recovery)$/.test(page));
  }
  function readerIsOpen() {
    var reader = document.querySelector('#reader-dialog');
    return Boolean(reader && reader.open);
  }
  function persistDismissal() {
    var app = value();
    if (app) app.tutorialDismissed = true;
    try { storage().setItem(STORAGE_PREFIX + identity(), 'dismissed'); } catch (ignore) {}
    // Read-only accounts still remember the guide locally without attempting a cloud write.
    var maySave = typeof currentUser === 'undefined' || !currentUser || typeof userCan !== 'function' || userCan('platform.sync');
    if (maySave && typeof save === 'function') { try { save(); } catch (ignore) {} }
  }
  function removeGuide() {
    if (!active) return;
    active.host.remove();
    active.highlight.remove();
    active = null;
  }
  function finish() {
    if (!active) return;
    var previousFocus = active.previousFocus;
    persistDismissal();
    removeGuide();
    if (previousFocus && previousFocus.isConnected && typeof previousFocus.focus === 'function') previousFocus.focus({ preventScroll: true });
    if (typeof notify === 'function') notify('Happy reading! Your next chapter is waiting.');
  }
  function visibleTarget(selector) {
    if (!selector) return null;
    return Array.from(document.querySelectorAll(selector)).find(function (element) {
      var rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && getComputedStyle(element).visibility !== 'hidden';
    }) || null;
  }
  function positionGuide(scrollTarget) {
    if (!active || !appIsReady()) return;
    var reading = readerIsOpen();
    active.host.hidden = reading || active.awaitingRouteRender;
    if (reading || active.awaitingRouteRender) { active.highlight.hidden = true; return; }
    var step = steps[active.index];
    var target = visibleTarget(step.target) || visibleTarget(step.fallback);
    if (target && scrollTarget) target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    var rect = target && target.getBoundingClientRect();
    var card = active.host;
    var margin = 14;
    var width = Math.min(350, window.innerWidth - margin * 2);
    card.style.width = width + 'px';
    card.style.maxHeight = Math.max(180, window.innerHeight - margin * 2) + 'px';
    var height = card.getBoundingClientRect().height;
    // On short screens, give the tip and its control separate vertical space.
    // Moving the page upward puts the control below the bubble; unlike centering,
    // this also works when the bubble is taller than half the viewport.
    if (target && scrollTarget && rect.top - margin < height + 16 && window.innerHeight - rect.bottom - margin < height + 16 && rect.height + height + margin * 2 + 16 <= window.innerHeight) {
      window.scrollBy({ top: rect.top - (height + margin + 16), behavior: 'instant' });
      rect = target.getBoundingClientRect();
    }
    if (scrollTarget) active.needsScroll = false;
    var left = rect ? Math.max(margin, Math.min(window.innerWidth - width - margin, rect.left + rect.width / 2 - width / 2)) : (window.innerWidth - width) / 2;
    var below = rect && rect.bottom + height + 18 < window.innerHeight - margin;
    var top = rect ? (below ? rect.bottom + 16 : rect.top - height - 16) : (window.innerHeight - height) / 2;
    top = Math.max(margin, Math.min(window.innerHeight - height - margin, top));
    card.style.left = Math.round(left) + 'px';
    card.style.top = Math.round(top) + 'px';
    card.dataset.placement = rect ? (below ? 'below' : 'above') : 'center';
    card.style.setProperty('--tour-arrow-left', Math.max(22, Math.min(width - 22, rect ? rect.left + rect.width / 2 - left : width / 2)) + 'px');
    active.highlight.hidden = !rect;
    if (rect) {
      active.highlight.style.left = (rect.left - 5) + 'px';
      active.highlight.style.top = (rect.top - 5) + 'px';
      active.highlight.style.width = (rect.width + 10) + 'px';
      active.highlight.style.height = (rect.height + 10) + 'px';
    }
  }
  function queueLayout() {
    if (layoutFrame != null) cancelAnimationFrame(layoutFrame);
    layoutFrame = requestAnimationFrame(function () { layoutFrame = null; positionGuide(Boolean(active && active.needsScroll)); });
  }
  function showStep(index) {
    if (!active) return;
    active.index = Math.max(0, Math.min(steps.length - 1, index));
    var step = steps[active.index];
    active.host.querySelector('[data-tour-count]').textContent = (active.index + 1) + ' OF ' + steps.length;
    active.host.querySelector('#reader-tour-title').textContent = step.title;
    active.host.querySelector('[data-tour-copy]').textContent = step.copy;
    active.host.querySelector('[data-tour-back]').hidden = active.index === 0;
    active.host.querySelector('[data-tour-next]').textContent = active.index === steps.length - 1 ? 'Let’s read' : 'Next';
    active.needsScroll = true;
    active.awaitingRouteRender = typeof route === 'function' && route() !== step.route;
    if (active.awaitingRouteRender) location.hash = step.route;
    // A route change renders asynchronously. Keep the scroll request pending until
    // mountReaderTour runs after the target page has actually been rendered.
    queueLayout();
  }
  function startGuide() {
    if (active || dismissed() || !appIsReady() || readerIsOpen()) return;
    var host = document.createElement('section');
    host.className = 'reader-tour-bubble';
    host.setAttribute('role', 'region');
    host.setAttribute('aria-labelledby', 'reader-tour-title');
    host.setAttribute('aria-live', 'polite');
    host.setAttribute('tabindex', '-1');
    host.innerHTML = '<button type="button" class="reader-tour-close" data-tour-close aria-label="Close tutorial" title="Close tutorial">' +
      (typeof uiIcon === 'function' ? uiIcon('close', 18) : '<span aria-hidden="true">×</span>') + '</button>' +
      '<div class="reader-tour-kicker">A QUICK HELLO <span data-tour-count></span></div>' +
      '<h2 id="reader-tour-title"></h2><p data-tour-copy></p>' +
      '<div class="reader-tour-actions"><button type="button" data-tour-back>Back</button><button type="button" data-tour-next>Next</button></div>' +
      '<span class="reader-tour-note">Close this guide anytime. It only appears once.</span>';
    var highlight = document.createElement('div');
    highlight.className = 'reader-tour-highlight';
    highlight.setAttribute('aria-hidden', 'true');
    document.body.append(highlight, host);
    active = { host: host, highlight: highlight, index: 0, previousFocus: document.activeElement, owner: identity() };
    host.querySelector('[data-tour-close]').addEventListener('click', finish);
    host.querySelector('[data-tour-back]').addEventListener('click', function () { showStep(active.index - 1); });
    host.querySelector('[data-tour-next]').addEventListener('click', function () { if (active.index === steps.length - 1) finish(); else showStep(active.index + 1); });
    showStep(0);
    host.focus({ preventScroll: true });
  }

  window.mountReaderTour = function () {
    if (active) {
      if (!appIsReady() || active.owner !== identity() || dismissed()) removeGuide();
      else {
        if (active.awaitingRouteRender && (typeof route !== 'function' || route() === steps[active.index].route)) active.awaitingRouteRender = false;
        queueLayout();
      }
      return;
    }
    clearTimeout(startTimer);
    if (!appIsReady() || dismissed() || readerIsOpen()) return;
    startTimer = setTimeout(startGuide, 850);
  };
  window.addEventListener('resize', queueLayout);
  window.addEventListener('scroll', queueLayout, true);
  document.addEventListener('click', queueLayout);
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && active) { event.preventDefault(); finish(); }
  });
})();
