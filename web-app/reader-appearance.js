/* Reader colour preference, independent of voice playback and account screens. */
(function () {
  'use strict';

  function currentAccent() {
    return typeof state === 'object' && state.readerAccent === 'blue' ? 'blue' : 'purple';
  }
  function applyAccent() {
    document.body.dataset.readerAccent = currentAccent();
    document.querySelectorAll('[data-reader-accent-choice]').forEach(function (button) {
      button.setAttribute('aria-checked', String(button.dataset.readerAccentChoice === currentAccent()));
    });
  }
  window.mountReaderAppearance = function () {
    applyAccent();
    if (typeof route !== 'function' || route() !== 'you') return;
    var page = document.querySelector('#view .page');
    if (!page || page.querySelector('[data-reader-appearance]')) return;
    var section = document.createElement('section');
    section.className = 'section panel reader-appearance';
    section.dataset.readerAppearance = '';
    section.innerHTML = '<div class="section-head"><div><span class="eyebrow">YOUR COLOUR, YOUR READING ROOM</span><h3>Neon colour</h3><p class="subtle">Purple is the original. Choose the glow that feels like you.</p></div></div>' +
      '<div class="reader-accent-options" role="radiogroup" aria-label="Neon colour">' +
      '<button type="button" class="reader-accent-option" role="radio" data-reader-accent-choice="purple" aria-checked="false"><span class="reader-accent-swatch" aria-hidden="true"></span><span><strong>Neon purple</strong><small>Original &middot; default</small></span></button>' +
      '<button type="button" class="reader-accent-option" role="radio" data-reader-accent-choice="blue" aria-checked="false"><span class="reader-accent-swatch" aria-hidden="true"></span><span><strong>Electric blue</strong><small>A cooler glow</small></span></button></div>';
    var sounds = page.querySelector('[data-sound-preferences]');
    var foot = page.querySelector('.page-foot');
    if (sounds) sounds.before(section); else if (foot) foot.before(section); else page.append(section);
    applyAccent();
  };
  document.addEventListener('click', function (event) {
    var button = event.target.closest('[data-reader-accent-choice]');
    if (!button || typeof state !== 'object') return;
    var accent = button.dataset.readerAccentChoice;
    if (accent !== 'purple' && accent !== 'blue') return;
    state.readerAccent = accent;
    applyAccent();
    if (typeof save === 'function') save();
  });
  document.addEventListener('keydown', function (event) {
    var button = event.target.closest('[data-reader-accent-choice]');
    if (!button || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    var next = document.querySelector('[data-reader-accent-choice="' + (button.dataset.readerAccentChoice === 'purple' ? 'blue' : 'purple') + '"]');
    if (next) { next.click(); next.focus(); }
  });
  applyAccent();
})();
