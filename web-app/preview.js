/* Standalone UI entry: example data and session-only changes, with no account or AI service. */
(function () {
  'use strict';

  const PREVIEW_KEY = 'echo-reader-design-preview-v1';

  function exampleState() {
    const importedExamples = samples.map((book, index) => ({
      ...book,
      text: index === 2 ? Array.from({ length: 8 }, (_, chapter) => `Reading sample ${chapter + 1}\n\n${book.text}`).join('\n\n') : book.text,
      isUserBook: true,
      format: 'txt',
      progress: [0, 42, 18, 0, 0, 0][index] || 0,
      mood: ['Mysterious', 'Atmospheric', 'Restful', 'Thoughtful', 'Hopeful', 'Atmospheric'][index],
    })).filter((book) => book.id !== 'shadow' && book.id !== 'quiet');
    const exampleBooks = importedExamples.concat(createEchoReaderSampleBooks());
    const selected = exampleBooks.find((book) => book.id === 'echo-sample-quiet') || exampleBooks[0];
    return {
      books: exampleBooks,
      plans: [{
        id: 'preview-evening',
        title: 'A little reading before bed',
        detail: 'Make room for a quiet chapter at the end of the day.',
        tag: 'EVENING RITUAL',
        days: 7,
        done: 2,
        minutes: 15,
        completedDates: [],
        bookId: selected ? selected.id : '',
      }],
      favorites: exampleBooks.slice(0, 2).map((book) => book.id),
      player: selected ? selected.id : null,
      playerPosition: 12,
      playerDuration: selected ? estimateDuration(playbackText(selected)) : 0,
      avatar: null,
      sessions: 0,
      name: 'Reader',
      minutes: 0,
      speed: 1,
      theme: 'dark',
      readerAccent: 'original',
      readerThemeVersion: 3,
      followNarration: true,
      playerCharacter: null,
      voice: '',
      pageSound: true,
      importSound: true,
      notificationSound: true,
      readerPositions: {},
      starterBooksVersion: 1,
      deletedStarterBookIds: [],
      readerNotifications: [],
    };
  }

  let previewState = exampleState();
  try {
    const saved = JSON.parse(sessionStorage.getItem(PREVIEW_KEY) || 'null');
    if (saved && Array.isArray(saved.books) && Array.isArray(saved.plans)) {
      previewState = { ...previewState, ...saved, ...readerThemeState(saved) };
      // Earlier preview fixtures labelled these two sample titles as imports.
      // Convert only those known fixtures; preserve files added by the tester.
      if (!Number(saved.starterBooksVersion)) {
        const sampleIds = { shadow: 'echo-sample-shadow', quiet: 'echo-sample-quiet' };
        previewState.books = previewState.books.filter((book) => !sampleIds[book.id]);
        previewState.favorites = (previewState.favorites || []).map((id) => sampleIds[id] || id);
        previewState.player = sampleIds[previewState.player] || previewState.player;
        previewState.plans = previewState.plans.map((plan) => ({ ...plan, bookId: sampleIds[plan.bookId] || plan.bookId }));
        previewState.starterBooksVersion = 0;
        ensureEchoReaderSamples(previewState);
        const narrated = previewState.books.find((book) => book.id === previewState.player);
        if (narrated) previewState.playerDuration = estimateDuration(playbackText(narrated));
        const routeId = decodeURIComponent(location.hash.slice('#read/'.length));
        if (location.hash.startsWith('#read/') && sampleIds[routeId]) history.replaceState(null, '', location.pathname + location.search + '#read/' + sampleIds[routeId]);
      }

    }
  } catch (ignore) {}

  if (new URLSearchParams(location.search).get('empty') === '1') {
    previewState = { ...exampleState(), books: [], plans: [], favorites: [], player: null, playerPosition: 0, playerDuration: 0, starterBooksVersion: 1, deletedStarterBookIds: ['echo-sample-shadow', 'echo-sample-quiet'] };
  }

  currentUser = null;
  state = previewState;
  playbackActive = false;
  playbackPaused = Boolean(state.player);

  // The normal entry uses account services. This page never starts authentication,
  // and preview changes never enter the real library's localStorage namespace.
  save = function savePreview() {
    try {
      sessionStorage.setItem(PREVIEW_KEY, JSON.stringify(state));
    } catch (ignore) {
      notify('This preview could not save more changes in this tab.');
      return false;
    }
  };
  requestJSON = async function unavailablePreviewAccountService() {
    throw new Error('Account services are not connected in design preview.');
  };

  document.body.classList.add('reader-ui', 'design-preview');
  const notice = document.createElement('aside');
  notice.className = 'design-preview-banner';
  notice.setAttribute('aria-label', 'Design preview information');
  notice.innerHTML = '<div><strong>Design preview</strong><span>Example library · changes stay in this preview</span></div><div class="design-preview-actions"><button type="button" data-preview-reset>Reset example</button><a href="index.html">Open sign-in</a></div>';
  document.body.prepend(notice);
  notice.querySelector('[data-preview-reset]').addEventListener('click', function () {
    stopPlayback();
    state = exampleState();
    playbackPaused = Boolean(state.player);
    save();
    document.querySelector('#global-search').value = '';
    location.hash = 'home';
    render();
    notify('Example library reset. Your account library has not changed.');
  });

  document.querySelector('#auth-view').hidden = true;
  document.querySelector('.app-shell').hidden = false;
  document.querySelector('#global-search').value = '';
  if (!location.hash || /^(#admin|#verify|#reset|#recover)/.test(location.hash)) {
    history.replaceState(null, '', location.pathname + location.search + '#home');
  }
  render();
  dateClockTimer();
  hideSplash();
})();
