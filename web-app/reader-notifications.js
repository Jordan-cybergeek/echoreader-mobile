/* A persistent inbox for brief app notices, announcements and support replies. */
(function () {
  'use strict';

  var MAX_NOTICES = 100;
  var persisting = false;
  var suppressRecord = false;
  var remoteBusy = false;
  var remoteOwner = '';
  var lastRemoteCheck = 0;
  var remoteHasLoaded = false;
  var dialog = null;
  var listNode = null;
  var statusNode = null;
  var returnFocus = null;

  function appState() { return typeof state === 'object' && state ? state : null; }
  function account() { return typeof currentUser === 'object' && currentUser ? currentUser : null; }
  function can(permission) { return Boolean(account() && typeof userCan === 'function' && userCan(permission)); }
  function ready() {
    var shell = document.querySelector('.app-shell');
    return Boolean(shell && !shell.hidden);
  }
  function notices() {
    var app = appState();
    if (!app) return [];
    if (!Array.isArray(app.readerNotifications)) app.readerNotifications = [];
    return app.readerNotifications;
  }
  function validText(value, maximum) {
    return String(value == null ? '' : value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, maximum);
  }
  function noticeDate(value) {
    var input = value;
    if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(input)) input = input.replace(' ', 'T') + 'Z';
    var date = input ? new Date(input) : new Date();
    return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
  }
  function orderedNotices() {
    return notices().filter(function (entry) { return entry && typeof entry === 'object' && entry.text; }).slice().sort(function (a, b) {
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }
  function persist() {
    if (persisting || !appState()) return;
    persisting = true;
    try {
      if (account() && !can('platform.sync')) {
        if (typeof KEY !== 'undefined') localStorage.setItem(KEY + ':user-' + account().id, JSON.stringify(appState()));
      } else if (typeof save === 'function') save();
    } catch (ignore) {
      // Keeping an inbox must never cause repeated storage-error notices.
    } finally { persisting = false; }
  }
  function trimHistory() {
    var app = appState();
    if (!app || notices().length <= MAX_NOTICES) return;
    var ordered = orderedNotices();
    while (ordered.length > MAX_NOTICES) {
      var remove = -1;
      for (var i = ordered.length - 1; i >= 0; i--) if (ordered[i].read) { remove = i; break; }
      ordered.splice(remove < 0 ? ordered.length - 1 : remove, 1);
    }
    app.readerNotifications = ordered;
  }
  function backgroundNotice(text) {
    return /^(Reading aloud with |Reading voice set to |Using your device voice for this part|Using the best voice on this device|Saved on this device\. Account sync will retry|Storage is full\.|This account is in read-only mode\.)/i.test(text);
  }
  function makeId() { return 'notice-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9); }

  window.recordReaderNotification = function (message, options) {
    if (persisting || suppressRecord || !appState()) return null;
    var settings = options || {};
    var text = validText(message, 1200);
    if (!text || (!settings.remoteId && backgroundNotice(text))) return null;
    var title = validText(settings.title || 'EchoReader', 120);
    var remoteId = settings.remoteId ? validText(settings.remoteId, 100) : '';
    var createdAt = noticeDate(settings.createdAt);
    var entries = notices();
    var previous = entries.find(function (entry) {
      if (!entry || typeof entry !== 'object') return false;
      if (remoteId) return entry.remoteId === remoteId;
      return !entry.remoteId && entry.text === text && entry.title === title && Date.now() - new Date(entry.createdAt).getTime() < 30000;
    });
    if (previous) {
      // Preserve a local read acknowledgement while a server read request retries.
      if (settings.read && !previous.read) { previous.read = true; if (settings.persist !== false) persist(); updateBell(); renderInbox(); }
      return previous;
    }
    var entry = {
      id: makeId(), title: title, text: text, createdAt: createdAt,
      read: Boolean(settings.read || (!remoteId && dialog && dialog.open && settings.kind !== 'support')),
      kind: settings.kind === 'support' ? 'support' : settings.kind === 'announcement' ? 'announcement' : 'update',
      remoteId: remoteId
    };
    entries.push(entry);
    trimHistory();
    if (settings.persist !== false) persist();
    updateBell(); renderInbox();
    return entry;
  };

  function unreadCount() { return orderedNotices().filter(function (entry) { return !entry.read; }).length; }
  function updateBell() {
    var bell = document.querySelector('#reader-notification-bell');
    if (!bell) return;
    var count = unreadCount();
    bell.setAttribute('aria-label', 'Updates and messages' + (count ? ', ' + count + ' unread' : ''));
    bell.setAttribute('title', count ? count + ' unread updates and messages' : 'Updates and messages');
    var badge = bell.querySelector('[data-reader-notice-count]');
    badge.hidden = count === 0;
    badge.textContent = count > 99 ? '99+' : String(count);
  }
  function textElement(tag, className, text) {
    var element = document.createElement(tag);
    if (className) element.className = className;
    element.textContent = text;
    return element;
  }
  function dateLabel(value) {
    var date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
  }
  function renderInbox() {
    if (!dialog || !dialog.open || !listNode) return;
    var entries = orderedNotices();
    var fragment = document.createDocumentFragment();
    if (!entries.length) {
      var empty = textElement('div', 'reader-notices-empty', 'You\u2019re all caught up. Updates and messages will stay here when they arrive.');
      fragment.appendChild(empty);
    }
    entries.forEach(function (entry) {
      var article = document.createElement('article');
      article.className = 'reader-notice' + (entry.read ? '' : ' is-unread');
      var top = document.createElement('div'); top.className = 'reader-notice-top';
      top.appendChild(textElement('span', 'reader-notice-kind', entry.kind === 'support' ? 'Support message' : entry.kind === 'announcement' ? 'Update' : 'EchoReader'));
      if (!entry.read) top.appendChild(textElement('span', 'reader-notice-unread', 'Unread'));
      article.appendChild(top);
      article.appendChild(textElement('h3', '', entry.title || 'EchoReader'));
      article.appendChild(textElement('p', '', entry.text));
      var time = textElement('time', '', dateLabel(entry.createdAt)); time.dateTime = entry.createdAt;
      article.appendChild(time);
      if (entry.kind === 'support') {
        var open = textElement('button', 'reader-notice-action', 'Open conversation');
        open.type = 'button'; open.dataset.readerOpenMessages = '';
        article.appendChild(open);
      } else if (!entry.read) {
        var read = textElement('button', 'reader-notice-action', 'Mark read');
        read.type = 'button'; read.dataset.readerNoticeRead = entry.id;
        article.appendChild(read);
      }
      fragment.appendChild(article);
    });
    listNode.replaceChildren(fragment);
    var count = unreadCount();
    statusNode.textContent = count ? count + ' unread' : 'All caught up';
    var mark = dialog.querySelector('[data-reader-notice-read-all]');
    mark.disabled = !entries.some(function (entry) { return !entry.read && entry.kind !== 'support'; });
    var support = dialog.querySelector('[data-reader-open-messages]');
    support.hidden = !can('platform.support') || Boolean(account() && account().is_admin);
    var refresh = dialog.querySelector('[data-reader-notice-refresh]');
    refresh.hidden = !can('platform.notifications') && !can('platform.support');
    refresh.disabled = remoteBusy;
  }
  function markUpdatesRead(id) {
    var changed = false;
    var remote = [];
    notices().forEach(function (entry) {
      if (!entry || entry.kind === 'support' || entry.read || (id && entry.id !== id)) return;
      entry.read = true; changed = true;
      if (/^announcement-\d+$/.test(entry.remoteId || '')) remote.push(Number(entry.remoteId.slice(13)));
    });
    if (changed) { persist(); updateBell(); renderInbox(); }
    if (can('platform.notifications') && typeof requestJSON === 'function') {
      remote.forEach(function (remoteId) {
        requestJSON('/api/notifications.php?action=read', { method: 'POST', body: JSON.stringify({ id: remoteId }) }).catch(function () {});
      });
    }
  }
  window.markReaderSupportNotificationsRead = function () {
    var changed = false;
    notices().forEach(function (entry) { if (entry && entry.kind === 'support' && !entry.read) { entry.read = true; changed = true; } });
    if (changed) { persist(); updateBell(); renderInbox(); }
  };
  function ensureDialog() {
    if (dialog && dialog.isConnected) return;
    dialog = document.createElement('dialog');
    dialog.id = 'reader-notification-dialog';
    dialog.className = 'reader-notification-dialog';
    dialog.setAttribute('aria-labelledby', 'reader-notification-title');
    dialog.innerHTML = '<header class="reader-notices-head"><div><span class="eyebrow">YOUR ECHOREADER</span><h2 id="reader-notification-title">Updates &amp; messages</h2><p data-reader-notice-status role="status"></p></div><button type="button" class="reader-notices-close" data-reader-notice-close aria-label="Close updates and messages">' + (typeof uiIcon === 'function' ? uiIcon('close', 20) : 'Close') + '</button></header>' +
      '<div class="reader-notices-toolbar"><button type="button" data-reader-notice-read-all>Mark updates read</button><button type="button" data-reader-notice-refresh>Check for updates</button><button type="button" data-reader-open-messages>Open messages</button></div>' +
      '<div class="reader-notification-list" aria-label="Recent updates and messages"></div><footer class="reader-notices-foot">Recent updates stay here after their small pop-up closes.</footer>';
    document.body.appendChild(dialog);
    listNode = dialog.querySelector('.reader-notification-list');
    statusNode = dialog.querySelector('[data-reader-notice-status]');
    dialog.addEventListener('click', function (event) { if (event.target === dialog) closeInbox(); });
    dialog.addEventListener('close', function () { var trigger = returnFocus; returnFocus = null; if (trigger && trigger.isConnected) trigger.focus({ preventScroll: true }); });
  }
  function closeInbox() { if (dialog && dialog.open) dialog.close(); }
  window.openReaderNotifications = function () {
    if (!ready()) return;
    ensureDialog();
    returnFocus = document.activeElement;
    if (!dialog.open) dialog.showModal();
    renderInbox();
    // Opening this inbox acknowledges ordinary updates. Support replies stay unread
    // until the actual conversation is opened through the existing support screen.
    markUpdatesRead();
    pollRemote(false);
  };
  function remoteToast(entry) {
    if (typeof notify !== 'function' || !entry) return;
    suppressRecord = true;
    try { notify(entry.kind === 'support' ? 'You have a new message from EchoReader support.' : entry.title); }
    finally { suppressRecord = false; }
  }
  function pollRemote(force) {
    var user = account();
    if (!user || !ready() || typeof requestJSON !== 'function') return Promise.resolve();
    var owner = String(user.id);
    if (owner !== remoteOwner) { remoteOwner = owner; lastRemoteCheck = 0; remoteHasLoaded = false; }
    if (remoteBusy || (!force && Date.now() - lastRemoteCheck < 60000)) return Promise.resolve();
    var jobs = [];
    if (can('platform.notifications')) jobs.push({ kind: 'announcement', url: '/api/notifications.php?action=list' });
    if (!user.is_admin && can('platform.support')) jobs.push({ kind: 'support', url: '/api/messages.php?action=unread' });
    if (!jobs.length) return Promise.resolve();
    remoteBusy = true; lastRemoteCheck = Date.now(); renderInbox();
    var known = new Set(notices().map(function (entry) { return entry && entry.remoteId; }));
    return Promise.allSettled(jobs.map(function (job) { return requestJSON(job.url).then(function (result) { return { kind: job.kind, result: result }; }); })).then(function (results) {
      if (!account() || String(account().id) !== owner) return;
      var changed = false; var fresh = [];
      results.forEach(function (result) {
        if (result.status !== 'fulfilled') return;
        var payload = result.value;
        var rows = payload.kind === 'support' ? payload.result.messages : payload.result.notifications;
        if (!Array.isArray(rows)) return;
        rows.slice().reverse().forEach(function (row) {
          if (!row || !Number.isSafeInteger(Number(row.id)) || Number(row.id) < 1) return;
          var remoteId = payload.kind + '-' + Number(row.id);
          var previous = notices().find(function (entry) { return entry && entry.remoteId === remoteId; });
          var wasRead = previous && previous.read;
          var entry = window.recordReaderNotification(payload.kind === 'support' ? row.body : row.message, {
            title: payload.kind === 'support' ? 'EchoReader support' : row.title || 'EchoReader update',
            kind: payload.kind, remoteId: remoteId, createdAt: row.created_at || row.delivered_at,
            read: payload.kind === 'announcement' && Boolean(row.read_at), persist: false
          });
          if (entry && (!known.has(remoteId) || wasRead !== entry.read)) changed = true;
          if (entry && !known.has(remoteId) && !entry.read) fresh.push(entry);
        });
      });
      if (changed) persist();
      if (remoteHasLoaded && fresh.length) remoteToast(fresh[fresh.length - 1]);
      remoteHasLoaded = true;
      if (dialog && dialog.open) markUpdatesRead();
    }).catch(function () {}).finally(function () { remoteBusy = false; updateBell(); renderInbox(); });
  }
  window.mountReaderNotifications = function () {
    if (!ready()) { closeInbox(); return; }
    var bar = document.querySelector('.topbar');
    if (!bar) return;
    var bell = bar.querySelector('#reader-notification-bell');
    if (!bell) {
      bell = document.createElement('button');
      bell.id = 'reader-notification-bell'; bell.className = 'reader-notification-bell'; bell.type = 'button';
      bell.setAttribute('aria-haspopup', 'dialog');
      bell.innerHTML = (typeof uiIcon === 'function' ? uiIcon('bell', 21) : '<span>Updates</span>') + '<span class="reader-notification-count" data-reader-notice-count aria-hidden="true" hidden></span>';
      var avatar = bar.querySelector('.avatar'); if (avatar) avatar.before(bell); else bar.appendChild(bell);
      bell.addEventListener('click', window.openReaderNotifications);
    }
    trimHistory(); updateBell(); renderInbox(); pollRemote(false);
  };
  document.addEventListener('click', function (event) {
    if (event.target.closest('[data-reader-notice-close]')) { closeInbox(); return; }
    if (event.target.closest('[data-reader-notice-read-all]')) { markUpdatesRead(); return; }
    if (event.target.closest('[data-reader-notice-refresh]')) { pollRemote(true); return; }
    var read = event.target.closest('[data-reader-notice-read]');
    if (read) { markUpdatesRead(read.dataset.readerNoticeRead); return; }
    if (event.target.closest('[data-reader-open-messages]')) {
      closeInbox();
      if (account() && typeof openSupportCenter === 'function') openSupportCenter();
    }
  });
  // A visible app receives new updates without requiring a page change.
  setInterval(function () { if (document.visibilityState !== 'hidden') pollRemote(false); }, 60000);
})();
