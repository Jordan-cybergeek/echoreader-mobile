/* Local phone-testing entry. No account, cloud voice or AI service starts here. */
(function () {
  'use strict';

  const PHONE_STORAGE_KEY = 'echo-reader-phone-test-v1';
  let saving = false;
  let storageWarningShown = false;

  function initialPhoneState() {
    return {
      books: [], plans: [], favorites: [], savedBookIds: [], player: null,
      playerPosition: 0, playerDuration: 0, playerCharacter: null,
      avatar: null, sessions: 0, name: 'Reader', minutes: 0, speed: 1,
      theme: 'dark', readerAccent: 'original', readerThemeVersion: 3,
      voice: '', followNarration: true, tutorialDismissed: false,
      pageSound: true, importSound: true, notificationSound: true,
      readerPositions: {}, readerNotifications: [],
      starterBooksVersion: 0, deletedStarterBookIds: []
    };
  }
  function nonnegative(value) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.max(0, number) : 0;
  }
  function restorePhoneState(saved) {
    const fresh = initialPhoneState();
    if (!saved || typeof saved !== 'object' || Array.isArray(saved) || !Array.isArray(saved.books)) return fresh;
    const books = saved.books.filter((book) => book && typeof book === 'object' && typeof book.id === 'string' && typeof book.title === 'string');
    const plans = Array.isArray(saved.plans) ? saved.plans.filter((plan) => plan && typeof plan === 'object' && typeof plan.id === 'string' && typeof plan.title === 'string') : [];
    const positions = saved.readerPositions && typeof saved.readerPositions === 'object' && !Array.isArray(saved.readerPositions) ? saved.readerPositions : {};
    const speed = Number(saved.speed);
    const player = books.some((book) => book.id === saved.player) ? saved.player : null;
    return {
      ...fresh, books, plans,
      favorites: Array.isArray(saved.favorites) ? saved.favorites.filter((id) => typeof id === 'string') : [],
      savedBookIds: Array.isArray(saved.savedBookIds) ? saved.savedBookIds.filter((id) => typeof id === 'string') : [],
      nativeReadingClock: saved.nativeReadingClock && typeof saved.nativeReadingClock === 'object' ? saved.nativeReadingClock : null,
      player, playerPosition: player ? nonnegative(saved.playerPosition) : 0,
      playerDuration: player ? nonnegative(saved.playerDuration) : 0,
      playerCharacter: player && Number.isFinite(saved.playerCharacter) ? nonnegative(saved.playerCharacter) : null,
      avatar: typeof saved.avatar === 'string' ? saved.avatar : null,
      sessions: Math.floor(nonnegative(saved.sessions)), minutes: nonnegative(saved.minutes),
      name: typeof saved.name === 'string' && saved.name.trim() ? saved.name.trim().slice(0, 80) : 'Reader',
      speed: Number.isFinite(speed) && speed >= 0.5 && speed <= 2 ? speed : 1,
      ...readerThemeState(saved),
      voice: typeof saved.voice === 'string' && !saved.voice.startsWith('cloud:') ? saved.voice : '',
      followNarration: saved.followNarration !== false,
      tutorialDismissed: saved.tutorialDismissed === true,
      pageSound: saved.pageSound !== false, importSound: saved.importSound !== false,
      notificationSound: saved.notificationSound !== false,
      readerPositions: positions,
      readerNotifications: Array.isArray(saved.readerNotifications) ? saved.readerNotifications.filter((entry) => entry && typeof entry === 'object' && typeof entry.text === 'string') : [],
      // A saved, empty library is intentional. Never restore deleted samples on restart.
      starterBooksVersion: Math.max(1, Math.floor(nonnegative(saved.starterBooksVersion))),
      deletedStarterBookIds: Array.isArray(saved.deletedStarterBookIds) ? saved.deletedStarterBookIds.filter((id) => typeof id === 'string') : []
    };
  }

  let stored = null;
  try { stored = JSON.parse(localStorage.getItem(PHONE_STORAGE_KEY) || 'null'); } catch (ignore) {}
  currentUser = null;
  state = restorePhoneState(stored);
  const addedSamples = ensureEchoReaderSamples(state);
  playbackActive = false;
  playbackPaused = Boolean(state.player);
  if (state.player) {
    const book = state.books.find((item) => item.id === state.player);
    state.playerDuration = estimateDuration(playbackText(book));
    state.playerPosition = Math.min(state.playerDuration, state.playerPosition);
  }

  save = function savePhoneLibrary() {
    if (saving) return;
    saving = true;
    try {
      localStorage.setItem(PHONE_STORAGE_KEY, JSON.stringify(state));
      storageWarningShown = false;
    } catch (ignore) {
      if (!storageWarningShown) {
        storageWarningShown = true;
        setTimeout(function () {
          notify('Your phone could not save more library changes. Free some storage before adding another book.');
        }, 0);
      }
    } finally { saving = false; }
  };
  requestJSON = async function unavailablePhoneAccountService() {
    throw new Error('Online accounts are not connected in this phone test.');
  };
  window.planRequest = function phoneMembershipInformation() {
    notify('Memberships and Ask Echo will be available in the connected app. This test uses phone voices and local books.');
  };

  function adaptPhoneProfile() {
    document.querySelectorAll('#view [data-logout], #view [data-open-inbox]').forEach(function (button) {
      const section = button.closest('section');
      const heading = section && section.querySelector('h3');
      if (heading && heading.textContent.trim() === 'Messages & support') section.remove();
      else button.remove();
    });
    document.querySelectorAll('#view [data-export]').forEach(function (button) { button.remove(); });
    const badge = document.querySelector('#view .account-card .tag');
    if (badge) badge.textContent = 'PHONE TEST';
    document.querySelectorAll('#view .split').forEach(function (row) {
      const title = row.querySelector('strong');
      if (!title || title.textContent.trim() !== 'Your account') return;
      title.textContent = 'Local library';
      const detail = row.querySelector('.subtle');
      if (detail) detail.textContent = 'Your books and reading plans are saved on this phone.';
    });
    if (typeof route === 'function' && route() === 'you') {
      const foot = document.querySelector('#view .page-foot');
      if (foot) foot.textContent = 'Phone test: your library stays on this device.';
    }
    if (typeof route === 'function' && route() === 'pricing') {
      const detail = document.querySelector('#view .pricing-grid + section .subtle');
      if (detail) detail.textContent = 'Memberships, online accounts and Ask Echo are not connected in this phone test. No payment is taken here.';
    }
  }
  const renderReader = render;
  render = function renderPhoneReader() {
    renderReader();
    adaptPhoneProfile();
  };

  document.body.classList.add('reader-ui', 'phone-test');
  const banner = document.createElement('aside');
  banner.className = 'design-preview-banner';
  banner.setAttribute('aria-label', 'Phone test information');
  banner.innerHTML = '<div><strong>Phone test</strong><span>Local books and phone voices</span></div><div class="design-preview-actions"><button type="button" data-phone-test-about>About this build</button></div>';
  document.body.prepend(banner);
  let about = null;
  banner.querySelector('[data-phone-test-about]').addEventListener('click', function () {
    if (!about) {
      about = document.createElement('dialog');
      about.className = 'library-delete-dialog';
      about.setAttribute('aria-labelledby', 'phone-test-title');
      about.innerHTML = '<div class="library-delete-dialog-content"><h2 id="phone-test-title">EchoReader phone test</h2><p>Try the design, two included short books, imports, page sounds, reading plans and the voices installed on your phone.</p><p>Your library is saved on this phone. Online features and file export are not connected in this separate test app.</p><p>This update adds Android media controls and background narration. Keep the original copies of your books. Please test playback with your screen locked too.</p><button type="button" class="btn primary" data-phone-test-close>Back to reading</button></div>';
      document.body.appendChild(about);
      about.querySelector('[data-phone-test-close]').addEventListener('click', function () { about.close(); });
      about.addEventListener('click', function (event) { if (event.target === about) about.close(); });
    }
    if (!about.open) about.showModal();
  });

  document.querySelector('#auth-view').hidden = true;
  document.querySelector('.app-shell').hidden = false;
  document.querySelector('#global-search').value = '';
  if (!location.hash || /^(#admin|#verify|#reset|#recover|#recovery)/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search + '#home');
  render();
  if (typeof syncNativeBook === 'function') syncNativeBook();
  dateClockTimer();
  hideSplash();
  if (addedSamples && typeof recordReaderNotification === 'function') recordReaderNotification('Your two EchoReader short samples are ready. You can also import your own books.', { title: 'Welcome to your phone test', kind: 'update' });
  save();
})();
