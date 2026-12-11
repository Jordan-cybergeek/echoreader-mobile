import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../web-app/reader-motion.js', import.meta.url), 'utf8');
let now = 0, nextTimer = 0;
const timers = new Map();
const calls = { animations: [] };
class Element {
  constructor(tag = 'div') {
    this.tagName = tag; this.children = []; this.dataset = {}; this.attributes = {}; this.style = { pointerEvents: '' };
    this.hidden = false; this.inert = false; this.isConnected = true; this.className = '';
    this.rect = { top: 20, bottom: 80, left: 20, right: 320, width: 300, height: 60 };
    const classes = new Set();
    this.classList = { toggle: (name, value) => value ? classes.add(name) : classes.delete(name), contains: name => classes.has(name) };
  }
  appendChild(child) { this.children.push(child); child.parent = this; child.isConnected = true; return child; }
  insertBefore(child, sibling) { const index = this.children.indexOf(sibling); this.children.splice(index < 0 ? 0 : index, 0, child); child.parent = this; return child; }
  get firstChild() { return this.children[0] || null; }
  contains(node) { return this === node || this.children.some(child => child.contains(node)); }
  focus() { document.activeElement = this; }
  querySelector(selector) {
    const name = selector.slice(1);
    for (const child of this.children) {
      if (child.className.split(' ').includes(name)) return child;
      const nested = child.querySelector(selector); if (nested) return nested;
    }
    return null;
  }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  removeAttribute(name) { delete this.attributes[name]; }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); this.isConnected = false; }
  getBoundingClientRect() { return this.rect; }
  animate(frames, options) {
    const animation = { frames, options, cancelled: false, onfinish: null, oncancel: null, cancel() { this.cancelled = true; if (this.oncancel) this.oncancel(); } };
    calls.animations.push(animation);
    return animation;
  }
}
const player = new Element(); player.hidden = true;
const eyebrow = new Element(); eyebrow.className = 'player-eyebrow'; player.appendChild(eyebrow);
const body = new Element('body'); body.appendChild(player);
const view = new Element('main');
const documentEvents = {}, windowEvents = {}, preferenceEvents = {};
const preference = { matches: false, addEventListener: (name, fn) => { preferenceEvents[name] = fn; } };
const document = {
  visibilityState: 'visible', body,
  querySelector: selector => selector === '#player' ? player : selector === '#view' ? view : null,
  createElement: tag => new Element(tag), createElementNS: (ns, tag) => new Element(tag),
  addEventListener: (name, fn) => { documentEvents[name] = fn; },
};
const context = {
  window: { innerWidth: 1280, innerHeight: 720, matchMedia: () => preference, addEventListener: (name, fn) => { windowEvents[name] = fn; } },
  document, console,
  state: { player: 'quiet' }, playbackActive: false, playbackPaused: true, playbackGeneration: 1,
  setTimeout: (fn, delay) => { const id = ++nextTimer; timers.set(id, { fn, time: now + delay }); return id; },
  clearTimeout: id => timers.delete(id),
};
vm.createContext(context); vm.runInContext(source, context);
const motion = context.window.readerMotion;
function advance(milliseconds) {
  const target = now + milliseconds;
  while (true) {
    const next = [...timers].filter(([, timer]) => timer.time <= target).sort((a, b) => a[1].time - b[1].time)[0];
    if (!next) break;
    timers.delete(next[0]); now = next[1].time; next[1].fn();
  }
  now = target;
}
function narration(source, bookId = 'quiet') { windowEvents['echo:narration-position']({ detail: { source, bookId } }); }

motion.showPlayer(player, 'quiet');
assert.equal(player.hidden, false);
assert.equal(calls.animations.length, 1, 'First appearance animates');
assert.deepEqual(Object.keys(calls.animations[0].frames[0]), ['opacity'], 'Player animation preserves the centering transform');
assert.equal(eyebrow.querySelector('.reader-player-wave').children.length, 5);
motion.showPlayer(player, 'quiet');
assert.equal(calls.animations.length, 1, 'Timeline and voice rerenders do not replay the entrance');

const stopButton = new Element('button'); player.appendChild(stopButton); document.activeElement = stopButton;
motion.hidePlayer(player);
assert.equal(document.activeElement, view, 'Closing a focused player moves focus to the reading surface before hiding controls');
assert.equal(player.hidden, false, 'Exit remains visible briefly');
assert.equal(player.inert, true, 'Exiting controls cannot be activated');
assert.equal(player.style.pointerEvents, 'none');
const staleHide = calls.animations.at(-1).onfinish;
motion.showPlayer(player, 'quiet');
assert.equal(player.inert, false, 'Rapid play restores control interaction');
assert.equal(player.getAttribute('aria-hidden'), null);
staleHide(); advance(400);
assert.equal(player.hidden, false, 'Old exit callbacks cannot hide a resumed player');
motion.hidePlayer(player); advance(200);
assert.equal(player.hidden, true, 'Timeout fallback completes an exit without browser events');
assert.equal(player.inert, false);

preference.matches = true; preferenceEvents.change();
const beforeReduced = calls.animations.length;
motion.showPlayer(player, 'quiet'); motion.hidePlayer(player);
assert.equal(calls.animations.length, beforeReduced, 'Reduce Motion skips player animation');
assert.equal(player.hidden, true, 'Reduced-motion hiding is immediate');
preference.matches = false;
player.rect.top = 900; player.rect.bottom = 960;
motion.showPlayer(player, 'quiet'); motion.hidePlayer(player);
assert.equal(calls.animations.length, beforeReduced, 'Offscreen players are not animated');
player.rect.top = 20; player.rect.bottom = 80;

const copy = new Element();
motion.pageChanged(copy, 1);
const oldPage = calls.animations.at(-1);
motion.pageChanged(copy, -1);
assert.equal(oldPage.cancelled, true, 'Rapid page changes cancel obsolete fades');
assert.deepEqual(Object.keys(calls.animations.at(-1).frames[0]), ['opacity'], 'Reading text never moves or scales');

context.playbackActive = true; context.playbackPaused = false;
motion.showPlayer(player, 'quiet');
assert.equal(player.dataset.motionPlaying, 'false', 'Loading speech does not animate the waveform');
narration('chunk'); assert.equal(player.dataset.motionPlaying, 'true');
narration('chunk-end'); assert.equal(player.dataset.motionPlaying, 'false', 'Cloud loading gaps leave the waveform still');
narration('cloud-audio'); assert.equal(player.dataset.motionPlaying, 'true');
context.playbackPaused = true; motion.showPlayer(player, 'quiet');
assert.equal(player.dataset.motionPlaying, 'false', 'Paused narration leaves the waveform still');
context.playbackPaused = false;
context.playbackGeneration++; motion.showPlayer(player, 'quiet');
assert.equal(player.dataset.motionPlaying, 'false', 'A previous generation cannot animate new loading speech');
narration('chunk');
document.visibilityState = 'hidden'; documentEvents.visibilitychange();
assert.equal(player.dataset.motionPlaying, 'false');
assert.equal(body.classList.contains('reader-motion-background'), true);
document.visibilityState = 'visible'; documentEvents.visibilitychange();
assert.equal(player.dataset.motionPlaying, 'true');

motion.importSucceeded(0);
assert.equal(body.querySelector('.reader-import-success'), null, 'Failed or empty imports show no success feedback');
motion.importSucceeded(1);
let notice = body.querySelector('.reader-import-success');
assert.equal(notice.querySelector('.reader-import-success-text').textContent, 'Book added');
assert.equal(notice.getAttribute('aria-hidden'), 'true', 'The normal toast remains the single announcement');
motion.importSucceeded(3);
notice = body.querySelector('.reader-import-success');
assert.equal(notice.querySelector('.reader-import-success-text').textContent, '3 books added');
assert.equal(body.children.filter(child => child.className === 'reader-import-success').length, 1);
advance(1900);
assert.equal(body.querySelector('.reader-import-success'), null, 'Success feedback is removed automatically');
preference.matches = true;
motion.importSucceeded(1); advance(1700);
assert.equal(body.querySelector('.reader-import-success'), null, 'Reduced-motion feedback also clears');

console.log('Reader motion tests passed: player lifecycle/races, reduced motion, offscreen behavior, stationary page fades, audio-ready waveform, and import feedback.');
