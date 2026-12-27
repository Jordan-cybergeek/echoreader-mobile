/* Reader colour preference, independent of voice playback and account screens. */
(function () {
  'use strict';

  var choices = ['original', 'purple', 'blue'];
  function currentAccent() {
    return typeof state === 'object' && state.readerThemeVersion === 3 && choices.includes(state.readerAccent) ? state.readerAccent : 'original';
  }
  function visualKey() {
    var account = typeof currentUser === 'object' && currentUser ? currentUser.id : 'guest';
    return 'echo-player-style:' + (document.body.classList.contains('design-preview') ? 'preview' : account);
  }
  function applyVisual() {
    var style = 'bars';
    try { var saved = localStorage.getItem(visualKey()); if (saved === 'wave' || saved === 'off') style = saved; } catch {}
    document.body.dataset.playerStyle = style;
    return style;
  }
  document.addEventListener('change', function (event) {
    if (event.target.id !== 'player-style') return;
    document.body.dataset.playerStyle = event.target.value;
    try { localStorage.setItem(visualKey(), event.target.value); } catch {
      notify('Player style changed for this session only.');
    }
  });
  function applyAccent() {
    document.body.dataset.readerAccent = currentAccent();
    document.querySelectorAll('[data-reader-accent-choice]').forEach(function (button) {
      var selected = button.dataset.readerAccentChoice === currentAccent();
      button.setAttribute('aria-checked', String(selected));
      button.tabIndex = selected ? 0 : -1;
    });
  }
  window.mountReaderAppearance = function () {
    applyAccent();
    applyVisual();
    if (typeof route !== 'function' || route() !== 'you') return;
    var page = document.querySelector('#view .page');
    if (!page || page.querySelector('[data-reader-appearance]')) return;
    var section = document.createElement('section');
    section.className = 'section panel reader-appearance';
    section.dataset.readerAppearance = '';
    section.innerHTML = '<div class="section-head"><div><span class="eyebrow">YOUR COLOUR, YOUR READING ROOM</span><h3>Colour theme</h3><p class="subtle">Choose your accent colour.</p></div></div>' +
      '<div class="reader-accent-options" role="radiogroup" aria-label="Colour theme">' +
      '<button type="button" class="reader-accent-option" role="radio" data-reader-accent-choice="original" aria-checked="false"><span class="reader-accent-swatch" aria-hidden="true"></span><span><strong>Original</strong><small>Neon pink &amp; blue &middot; default</small></span></button>' +
      '<button type="button" class="reader-accent-option" role="radio" data-reader-accent-choice="purple" aria-checked="false"><span class="reader-accent-swatch" aria-hidden="true"></span><span><strong>Neon Purple</strong><small>A vivid purple glow</small></span></button>' +
      '<button type="button" class="reader-accent-option" role="radio" data-reader-accent-choice="blue" aria-checked="false"><span class="reader-accent-swatch" aria-hidden="true"></span><span><strong>Neon Blue</strong><small>A cool electric glow</small></span></button></div>';
    section.insertAdjacentHTML('beforeend', `
      <div class="profile-setting-row">
        <label for="player-style"><strong>Player animation</strong></label>
        <div class="profile-setting-control">
          <select id="player-style">
            <option value="bars">Equalizer</option>
            <option value="wave">Waveform</option>
            <option value="off">Off · Neon progress bar</option>
          </select>
        </div>
      </div>`);
    section.querySelector('#player-style').value = applyVisual();
    var sounds = page.querySelector('[data-sound-preferences]');
    var foot = page.querySelector('.page-foot');
    if (sounds) sounds.before(section); else if (foot) foot.before(section); else page.append(section);
    applyAccent();
  };
  document.addEventListener('click', function (event) {
    var button = event.target.closest('[data-reader-accent-choice]');
    if (!button || typeof state !== 'object') return;
    var accent = button.dataset.readerAccentChoice;
    if (!choices.includes(accent)) return;
    state.readerAccent = accent;
    state.readerThemeVersion = 3;
    applyAccent();
    if (typeof save === 'function') save();
  });
  document.addEventListener('keydown', function (event) {
    var button = event.target.closest('[data-reader-accent-choice]');
    if (!button || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    var index = choices.indexOf(button.dataset.readerAccentChoice);
    var direction = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
    var nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? choices.length - 1 : (index + direction + choices.length) % choices.length;
    var next = document.querySelector('[data-reader-accent-choice="' + choices[nextIndex] + '"]');
    if (next) { next.click(); next.focus(); }
  });
  applyAccent();
})();
