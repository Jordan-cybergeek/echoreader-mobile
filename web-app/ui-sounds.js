/* User-provided sounds, played only for the matching user interface event. */
const uiSoundFiles = { page: 'assets/page-turn.mp3', import: 'assets/book-added.mp3', notification: 'assets/notification.mp3' };
const uiSoundSettings = { page: 'pageSound', import: 'importSound', notification: 'notificationSound' };
const uiSoundPlayers = new Map();
let lastNotificationSound = 0;
function stopUiSound(kind) {
  const audio = uiSoundPlayers.get(kind);
  if (audio) { audio.pause(); try { audio.currentTime = 0; } catch {} }
}
function playUiSound(kind) {
  if (!uiSoundFiles[kind] || typeof state === 'undefined' || state[uiSoundSettings[kind]] === false) return;
  if (kind === 'notification') {
    if (Date.now() - lastNotificationSound < 900) return;
    lastNotificationSound = Date.now();
  }
  try {
    let audio = uiSoundPlayers.get(kind);
    if (!audio) {
      audio = new Audio(new URL(uiSoundFiles[kind], document.baseURI).href);
      audio.preload = 'none';
      audio.volume = kind === 'page' ? 0.20 : 0.25;
      uiSoundPlayers.set(kind, audio);
    }
    audio.pause();
    audio.currentTime = 0;
    const result = audio.play();
    if (result && typeof result.catch === 'function') result.catch(() => {});
  } catch { /* A blocked or unavailable sound must never interrupt reading. */ }
}
function mountUiSoundSettings() {
  if (typeof route !== 'function' || route() !== 'you') return;
  const page = document.querySelector('#view .page');
  if (!page || page.querySelector('[data-sound-preferences]')) return;
  const section = document.createElement('section');
  section.className = 'section panel sound-preferences';
  section.dataset.soundPreferences = '';
  section.innerHTML = `<div class="section-head"><div><span class="eyebrow">MAKE IT YOURS</span><h3>Sounds &amp; feedback</h3><p class="subtle">Keep the little details you enjoy. Mute the rest.</p></div>${uiIcon('volume',24)}</div>` + [
    ['pageSound', 'Page turns', 'A gentle sound when you turn to the next reading page.'],
    ['importSound', 'Import button', 'Plays when you open the book picker.'],
    ['notificationSound', 'Notifications & plan completion', 'Feedback for notices and completed reading plans.'],
  ].map(([key, title, description]) => `<div class="sound-preference-row"><div><strong>${title}</strong><p>${description}</p></div><button type="button" class="sound-switch" role="switch" aria-label="${title}" aria-checked="${state[key] !== false}" data-sound-setting="${key}"><span></span></button></div>`).join('');
  const foot = page.querySelector('.page-foot');
  if (foot) foot.before(section); else page.append(section);
}
document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-sound-setting]');
  if (!button || typeof state === 'undefined') return;
  const key = button.dataset.soundSetting;
  if (!Object.values(uiSoundSettings).includes(key)) return;
  state[key] = state[key] === false;
  const kind = Object.keys(uiSoundSettings).find((name) => uiSoundSettings[name] === key);
  if (!state[key]) stopUiSound(kind);
  if (typeof save === 'function') save();
  button.setAttribute('aria-checked', String(state[key]));
});
