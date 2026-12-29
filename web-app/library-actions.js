/* Book menus keep personal collections and confirmed deletion in one place. */
(function () {
  'use strict';

  var pending = null;
  var confirmation = null;
  var activeMenu = null;
  function appState() { return typeof state === 'object' && state ? state : null; }
  function bookById(id) {
    var value = appState();
    return value && Array.isArray(value.books) ? value.books.find(function (book) { return book.id === id; }) : null;
  }
  function mayEdit() {
    return !(typeof currentUser === 'object' && currentUser && typeof userCan === 'function' && !userCan('platform.sync'));
  }
  function trashIcon() {
    return '<svg class="ui-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M9 6V4h6v2M5 6l1 15h12l1-15M10 10v7M14 10v7"/></svg>';
  }
  function optionsButton(book) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'library-options-trigger';
    button.dataset.libraryBookOptions = book.id;
    button.setAttribute('aria-label', 'Options for ' + book.title);
    button.setAttribute('aria-haspopup', 'menu');
    button.setAttribute('aria-expanded', 'false');
    button.innerHTML = '<svg class="ui-icon" width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>';
    return button;
  }
  function closeMenu(restore) {
    if (!activeMenu) return;
    var menu = activeMenu;
    activeMenu = null;
    menu.trigger.setAttribute('aria-expanded', 'false');
    menu.node.remove();
    if (restore) restoreFocus(menu.trigger);
  }
  function positionMenu() {
    if (!activeMenu) return;
    if (!activeMenu.trigger.isConnected) { closeMenu(false); return; }
    var rect = activeMenu.trigger.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > window.innerHeight) { closeMenu(false); return; }
    var menu = activeMenu.node;
    var width = Math.min(206, window.innerWidth - 24);
    menu.style.width = width + 'px';
    var height = menu.getBoundingClientRect().height;
    var below = rect.bottom + height + 8 < window.innerHeight - 12;
    menu.style.left = Math.max(12, Math.min(window.innerWidth - width - 12, rect.right - width)) + 'px';
    menu.style.top = Math.max(12, Math.min(window.innerHeight - height - 12, below ? rect.bottom + 7 : rect.top - height - 7)) + 'px';
  }
  function openMenu(book, trigger) {
    if (activeMenu && activeMenu.trigger === trigger) { closeMenu(true); return; }
    closeMenu(false);
    var menu = document.createElement('div');
    menu.className = 'library-book-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'Book options for ' + book.title);
    var inReader = trigger.closest('#reader-dialog');
    var actions = [];
    if (!inReader) actions.push(['read', 'Read book']);
    var isPlaying = typeof playbackActive !== 'undefined' && playbackActive && appState().player === book.id;
    actions.push(['listen', isPlaying ? 'Pause narration' : 'Listen']);
    var value = appState();
    var favorite = Array.isArray(value.favorites) && value.favorites.includes(book.id);
    var saved = Array.isArray(value.savedBookIds) && value.savedBookIds.includes(book.id);
    actions.push(['favorite', favorite ? 'Remove from Favorites' : 'Add to Favorites']);
    actions.push(['save', saved ? 'Remove from Saved' : 'Save for later']);
    if (inReader) actions.push(['audiobook', 'Audiobook storage']);
    if (!inReader) actions.push(['cover', 'Choose cover']);
    actions.push(['delete', 'Delete book']);
    actions.forEach(function (entry) {
      var button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('role', 'menuitem');
      button.dataset.libraryBookAction = entry[0];
      button.dataset.libraryBookId = book.id;
      if (entry[0] === 'delete') {
        button.className = 'is-destructive';
        button.innerHTML = trashIcon();
      } else if (entry[0] === 'favorite') {
        button.innerHTML = '<svg class="ui-icon" width="17" height="17" viewBox="0 0 24 24" fill="' + (favorite ? 'currentColor' : 'none') + '" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 2.8 5.8 6.4.9-4.6 4.5 1.1 6.4-5.7-3-5.7 3 1.1-6.4L2.8 9.7l6.4-.9z"/></svg>';
      } else if (typeof uiIcon === 'function') button.innerHTML = uiIcon(entry[0] === 'cover' ? 'library' : entry[0] === 'save' ? 'bookmark' : entry[0] === 'read' ? 'library' : entry[0] === 'audiobook' ? 'headphones' : isPlaying ? 'pause' : 'play', 17);
      var label = document.createElement('span');
      label.textContent = entry[1];
      button.append(label);
      menu.append(button);
    });
    (inReader || document.body).append(menu);
    activeMenu = { node: menu, trigger: trigger, bookId: book.id };
    trigger.setAttribute('aria-expanded', 'true');
    positionMenu();
    menu.querySelector('[role="menuitem"]').focus();
  }

  window.mountLibraryActions = function () {
    if (activeMenu && !activeMenu.trigger.isConnected) closeMenu(false);
    if (!mayEdit()) return;
    document.querySelectorAll('#view .book-card[data-open]').forEach(function (card) {
      var book = bookById(card.dataset.open);
      if (!book || card.parentElement.classList.contains('library-book-item')) return;
      // A sibling button keeps Delete outside the card's Open button semantics.
      var wrapper = document.createElement('div');
      wrapper.className = 'library-book-item';
      card.before(wrapper);
      wrapper.append(card, optionsButton(book));
    });
    document.querySelectorAll('#view .library-discover-book').forEach(function (card) {
      if (card.querySelector('[data-library-book-options]')) return;
      var opener = card.querySelector('[data-open]');
      var book = opener && bookById(opener.dataset.open);
      if (book) card.append(optionsButton(book));
    });
    var toolbar = document.querySelector('#reader-content .reader-toolbar');
    var listen = toolbar && toolbar.querySelector('[data-listen]');
    var book = listen && bookById(listen.dataset.listen);
    if (book && !toolbar.querySelector('[data-library-book-options]')) {
      var button = optionsButton(book);
      button.classList.add('library-options-reader');
      var done = toolbar.querySelector('[data-close-reader]');
      if (done) done.before(button); else toolbar.append(button);
    }
  };

  function restoreFocus(trigger) {
    var next = trigger && trigger.isConnected ? trigger : document.querySelector('#view');
    if (next && typeof next.focus === 'function') next.focus({ preventScroll: true });
  }
  function closeConfirmation() {
    if (confirmation && confirmation.open) confirmation.close();
  }
  function makeConfirmation() {
    if (confirmation) return confirmation;
    confirmation = document.createElement('dialog');
    confirmation.id = 'delete-book-dialog';
    confirmation.className = 'library-delete-dialog';
    confirmation.setAttribute('aria-labelledby', 'delete-book-heading');
    confirmation.setAttribute('aria-describedby', 'delete-book-description');
    confirmation.innerHTML = '<div class="library-delete-dialog-content"><span class="library-delete-symbol" aria-hidden="true">' + trashIcon() + '</span>' +
      '<h2 id="delete-book-heading">Delete book?</h2>' +
      '<p id="delete-book-description">Are you sure you want to delete <strong data-deletion-title></strong> from your EchoReader library?</p>' +
      '<p class="library-delete-note">This removes its reading position and its entries in Favorites and Saved. Your original file on your device stays untouched. Linked reading plans keep their progress.</p>' +
      '<div class="library-delete-confirm-actions"><button type="button" class="btn" data-cancel-book-delete>Cancel</button><button type="button" class="btn library-delete-confirm" data-confirm-book-delete>Delete book</button></div></div>';
    document.body.append(confirmation);
    confirmation.querySelector('[data-cancel-book-delete]').addEventListener('click', closeConfirmation);
    confirmation.querySelector('[data-confirm-book-delete]').addEventListener('click', function () {
      var request = pending;
      if (!request) return;
      var book = bookById(request.id);
      if (!book) { closeConfirmation(); return; }
      if (typeof canEditPersonalLibrary === 'function' ? !canEditPersonalLibrary() : !mayEdit()) { closeConfirmation(); return; }
      closeConfirmation();
      removeBookFromLibrary(book);
      restoreFocus(request.trigger);
    });
    confirmation.addEventListener('click', function (event) { if (event.target === confirmation) closeConfirmation(); });
    confirmation.addEventListener('close', function () {
      var request = pending;
      pending = null;
      if (request) restoreFocus(request.trigger);
    });
    return confirmation;
  }

  function removeBookFromLibrary(book) {
    var value = appState();
    if (!value) return;
    var id = book.id;
    var reader = document.querySelector('#reader-dialog');
    var readerBook = typeof activeBook === 'object' && activeBook ? activeBook.id : null;
    var wasPlaying = value.player === id;
    value.books = value.books.filter(function (item) { return item.id !== id; });
    value.favorites = (Array.isArray(value.favorites) ? value.favorites : []).filter(function (item) { return item !== id; });
    value.savedBookIds = (Array.isArray(value.savedBookIds) ? value.savedBookIds : []).filter(function (item) { return item !== id; });
    if (value.readerPositions && typeof value.readerPositions === 'object') delete value.readerPositions[id];
    value.plans = (Array.isArray(value.plans) ? value.plans : []).map(function (plan) {
      return plan.bookId === id ? Object.assign({}, plan, { bookId: '' }) : plan;
    });
    if (book.isEchoSample || /^echo-sample-/.test(id)) {
      var removed = Array.isArray(value.deletedStarterBookIds) ? value.deletedStarterBookIds : [];
      value.deletedStarterBookIds = Array.from(new Set(removed.concat(id)));
    }
    if (wasPlaying && typeof stopPlayback === 'function') stopPlayback();
    if (reader && reader.open && readerBook === id && typeof closeReader === 'function') closeReader();
    if (readerBook === id && typeof activeBook !== 'undefined') activeBook = null;
    if (typeof save === 'function') save();
    if (typeof render === 'function') render();
    if (typeof notify === 'function') notify('Deleted "' + book.title + '" from your library.');
  }

  function requestDeletion(book, trigger) {
    if (typeof canEditPersonalLibrary === 'function' ? !canEditPersonalLibrary() : !mayEdit()) return;
    var dialog = makeConfirmation();
    pending = { id: book.id, trigger: trigger };
    dialog.querySelector('[data-deletion-title]').textContent = book.title;
    if (!dialog.open) dialog.showModal();
    dialog.querySelector('[data-cancel-book-delete]').focus();
  }
  function toggleCollection(book, key, trigger) {
    if (typeof canEditPersonalLibrary === 'function' ? !canEditPersonalLibrary() : !mayEdit()) return;
    var value = appState();
    if (!value || !['favorites', 'savedBookIds'].includes(key)) return;
    var entries = Array.isArray(value[key]) ? value[key] : [];
    var alreadyAdded = entries.includes(book.id);
    value[key] = alreadyAdded ? entries.filter(function (id) { return id !== book.id; }) : Array.from(new Set(entries.concat(book.id)));
    if (typeof save === 'function') save();
    if (typeof render === 'function') render();
    restoreFocus(trigger);
    if (typeof notify === 'function') notify((alreadyAdded ? 'Removed from ' : 'Added to ') + (key === 'favorites' ? 'Favorites.' : 'Saved.'));
  }
  document.addEventListener('click', function (event) {
    var action = event.target.closest('[data-library-book-action]');
    if (action) {
      event.preventDefault();
      event.stopPropagation();
      var book = bookById(action.dataset.libraryBookId);
      var trigger = activeMenu && activeMenu.trigger;
      var chosen = action.dataset.libraryBookAction;
      closeMenu(false);
      if (!book) return;
      if (chosen === 'read' && typeof openReader === 'function') openReader(book.id);
      else if (chosen === 'listen' && typeof toggleSpeech === 'function') { toggleSpeech(book.id); restoreFocus(trigger); }
      else if (chosen === 'favorite') toggleCollection(book, 'favorites', trigger);
      else if (chosen === 'save') toggleCollection(book, 'savedBookIds', trigger);
      else if (chosen === 'cover') chooseBookCover(book);
      else if (chosen === 'audiobook') { if (typeof window.echoAudiobook?.openStorage === 'function') window.echoAudiobook.openStorage(book.id, trigger); }
      else if (chosen === 'delete') requestDeletion(book, trigger);
      return;
    }
    var button = event.target.closest('[data-library-book-options]');
    if (button) {
      event.preventDefault();
      event.stopPropagation();
      var book = bookById(button.dataset.libraryBookOptions);
      if (book) openMenu(book, button);
      return;
    }
    if (activeMenu && !activeMenu.node.contains(event.target)) closeMenu(false);
  });
  document.addEventListener('keydown', function (event) {
    if (!activeMenu) return;
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation(); closeMenu(true); return;
    }
    if (event.key === 'Tab') { closeMenu(true); return; }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault(); event.stopPropagation();
    var items = Array.from(activeMenu.node.querySelectorAll('[role="menuitem"]'));
    var current = items.indexOf(document.activeElement);
    var next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (current + (event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
    items[next].focus();
  }, true);
  window.addEventListener('resize', positionMenu);
  window.addEventListener('scroll', positionMenu, true);
  window.addEventListener('hashchange', function () { closeMenu(false); });
  var reader = document.querySelector('#reader-dialog');
  if (reader) reader.addEventListener('close', function () { closeMenu(false); });
})();
