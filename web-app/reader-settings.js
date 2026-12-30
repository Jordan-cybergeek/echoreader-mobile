/* A small settings shortcut on You, reusing the reader's existing controls. */
(function () {
  'use strict';

  var sheet = null;
  var opener = null;
  var returnFocus = true;
  var queued = false;
  var shortcuts = [
    ['profile', 'Profile', 'Picture and display name', '.profile-actions button', 'user'],
    ['voice', 'Voice settings', 'Preview and choose a narrator', '[data-voice-picker-open]', 'headphones'],
    ['storage', 'Audiobook storage', 'Manage downloads and audio quality', '[data-profile-storage-open]', 'library'],
    ['speed', 'Speech speed', 'Find a comfortable pace', '#speed-setting', 'clock'],
    ['theme', 'Colour theme', 'Original, Neon Purple or Neon Blue', '[data-reader-appearance]', 'sparkles'],
    ['sounds', 'Sound effects', 'Page turns, imports and notifications', '[data-sound-preferences]', 'volume']
  ];

  function gearIcon() {
    return '<svg class="ui-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m9 3-.7 2.2-2 .9-2.1-.5-1.5 2.6 1.5 1.7-.2 2.2-1.5 1.6L4 16.4l2.2-.4 1.8 1.3.5 2.2h3l.8-2.1 2-.9 2.1.5 1.5-2.6-1.5-1.7.2-2.2 1.5-1.6-1.5-2.6-2.2.4-1.8-1.3-.5-2.2z" transform="translate(1.5 1)"/><circle cx="12" cy="12" r="3"/></svg>';
  }
  function pageVisible() {
    var shell = document.querySelector('.app-shell');
    return shell && !shell.hidden && typeof route === 'function' && route() === 'you' && document.querySelector('#view .profile-hero');
  }
  function icon(name) { return typeof uiIcon === 'function' ? uiIcon(name, 20) : ''; }
  function closeSheet(restore) {
    returnFocus = restore !== false;
    if (sheet && sheet.open) sheet.close();
  }
  function ensureSheet() {
    if (sheet) return sheet;
    sheet = document.createElement('dialog');
    sheet.id = 'reader-settings-dialog';
    sheet.className = 'reader-settings-dialog';
    sheet.setAttribute('aria-labelledby', 'reader-settings-title');
    sheet.setAttribute('aria-describedby', 'reader-settings-description');
    sheet.innerHTML = '<div class="reader-settings-content"><div class="reader-settings-heading"><div><span class="eyebrow">YOUR READING ROOM</span><h2 id="reader-settings-title">Settings</h2></div><button type="button" class="reader-settings-close" data-reader-settings-close aria-label="Close settings">' + icon('close') + '</button></div>' +
      '<p class="subtle" id="reader-settings-description">Manage your profile and reading preferences.</p><div class="reader-settings-links">' +
      shortcuts.map(function (entry) {
        return '<button type="button" class="reader-settings-link" data-reader-settings-jump="' + entry[0] + '"><span class="reader-settings-link-icon">' + icon(entry[4]) + '</span><span><strong>' + entry[1] + '</strong><small>' + entry[2] + '</small></span>' + icon('chevronRight') + '</button>';
      }).join('') + '</div></div>';
    sheet.addEventListener('click', function (event) { if (event.target === sheet) closeSheet(true); });
    sheet.addEventListener('cancel', function (event) { event.preventDefault(); closeSheet(true); });
    sheet.addEventListener('close', function () {
      if (opener) opener.setAttribute('aria-expanded', 'false');
      if (returnFocus && opener && opener.isConnected) opener.focus({ preventScroll: true });
      opener = null;
    });
    document.body.appendChild(sheet);
    return sheet;
  }
  function openSheet(button) {
    if (!pageVisible()) return;
    opener = button;
    returnFocus = true;
    var dialog = ensureSheet();
    shortcuts.forEach(function (entry) {
      var target = document.querySelector('#view ' + entry[3]);
      dialog.querySelector('[data-reader-settings-jump="' + entry[0] + '"]').hidden = !target;
    });
    if (!dialog.open) dialog.showModal();
    button.setAttribute('aria-expanded', 'true');
    dialog.querySelector('[data-reader-settings-close]').focus();
  }
  function jumpTo(key, trigger) {
    var entry = shortcuts.find(function (item) { return item[0] === key; });
    if (!entry) return;
    var target = document.querySelector('#view ' + entry[3]);
    // Keep Settings underneath the dialog so Back returns to the same shortcut.
    if (key === 'voice' && window.echoVoicePicker) return window.echoVoicePicker.open(trigger);
    if (key === 'storage') return openStorage(trigger);
    closeSheet(false);
    if (!target) return;
    var section = target.closest('section') || target;
    var reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    section.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
    var focus = target.matches('button,select,input') ? target : target.querySelector('button[aria-checked="true"],button,select,input');
    if (focus) focus.focus({ preventScroll: true });
  }

  function openStorage(trigger) {
    if (window.echoAudiobook) return window.echoAudiobook.openStorage(null, trigger);
    if (typeof notify === 'function') notify('Audiobook storage is unavailable. Refresh the app and try again.');
  }

  window.mountReaderSettings = function () {
    if (sheet && sheet.open && (!pageVisible() || !opener || !opener.isConnected)) closeSheet(false);
    if (!pageVisible()) return;
    var page = document.querySelector('#view .page');
    if (!page || page.querySelector('[data-reader-settings-open]')) return;
    var title = page.querySelector('h1');
    if (!title) return;
    var heading = document.createElement('div');
    heading.className = 'reader-profile-title';
    title.before(heading);
    heading.appendChild(title);
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'reader-settings-trigger';
    button.dataset.readerSettingsOpen = '';
    button.setAttribute('aria-label', 'Open settings');
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-controls', 'reader-settings-dialog');
    button.setAttribute('aria-expanded', 'false');
    button.innerHTML = gearIcon() + '<span>Settings</span>';
    heading.appendChild(button);
  };
  function scheduleMount() {
    if (queued) return;
    queued = true;
    queueMicrotask(function () { queued = false; window.mountReaderSettings(); });
  }
  document.addEventListener('click', function (event) {
    var button = event.target && event.target.closest ? event.target.closest('[data-reader-settings-open],[data-reader-settings-close],[data-reader-settings-jump],[data-profile-storage-open]') : null;
    if (!button) return;
    if (button.hasAttribute('data-reader-settings-open')) openSheet(button);
    else if (button.hasAttribute('data-reader-settings-close')) closeSheet(true);
    else if (button.hasAttribute('data-profile-storage-open')) openStorage(button);
    else jumpTo(button.dataset.readerSettingsJump, button);
  });
  window.addEventListener('hashchange', function () { closeSheet(false); scheduleMount(); });
  var view = document.querySelector('#view');
  if (view && typeof MutationObserver === 'function') new MutationObserver(scheduleMount).observe(view, { childList: true, subtree: true });
  var shell = document.querySelector('.app-shell');
  if (shell && typeof MutationObserver === 'function') new MutationObserver(scheduleMount).observe(shell, { attributes: true, attributeFilter: ['hidden'] });
  scheduleMount();
})();
