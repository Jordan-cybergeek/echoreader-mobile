import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';

const source = fs.readFileSync(new URL('../web-app/reader-reading-time.js', import.meta.url), 'utf8');
let now = 10000, interval, opened = false, nativeReady = false, saved = 0;
const events = {}, documentEvents = {}, metric = { textContent: '' };
const context = {
  Date: { now: () => now }, Number, Math, Object,
  state: { minutes: 0 }, playbackActive: false, playbackPaused: false,
  save() { saved++; },
  setInterval(fn) { interval = fn; },
  window: { addEventListener(name, fn) { events[name] = fn; }, EchoApp: { ttsBookAvailable: () => nativeReady } },
  document: {
    hidden: false,
    querySelector() { return opened ? {} : null; },
    querySelectorAll() { return [metric]; },
    addEventListener(name, fn) { documentEvents[name] = fn; }
  }
};
vm.createContext(context); vm.runInContext(source, context);
const tick = (ms = 1000) => { now += ms; interval(); };
const native = value => events['echo:native-book-state']({ detail: value });

tick(); assert.equal(context.state.minutes, 0, 'browsing the library is not reading');
opened = true;
for (let i = 0; i < 30; i++) tick();
assert.ok(Math.abs(context.state.minutes - 0.5) < 0.0001, 'reading counts elapsed time without an eight-minute opening bonus');
assert.equal(metric.textContent, '30s');
context.document.hidden = true; tick(); assert.equal(metric.textContent, '30s', 'hidden manual reader is not counted');
context.document.hidden = false; opened = false;
context.playbackActive = true; tick();
assert.ok(context.state.minutes > 0.5, 'browser narration is counted while playing');
context.playbackPaused = true; const pausedAt = context.state.minutes; tick();
assert.equal(context.state.minutes, pausedAt, 'paused playback is not counted');

nativeReady = true; context.playbackPaused = false;
native({ sessionId: 'service-one', listenedMs: 10000, state: 'playing' });
const nativeAt = context.state.minutes; tick();
assert.equal(context.state.minutes, nativeAt, 'local timer does not duplicate native listening');
native({ sessionId: 'service-one', listenedMs: 10000, state: 'playing' });
assert.equal(context.state.minutes, nativeAt, 'duplicate native snapshot is ignored');
native({ sessionId: 'service-one', listenedMs: 9000, state: 'playing' });
assert.equal(context.state.minutes, nativeAt, 'older native elapsed clock cannot move the metric backwards');
context.document.hidden = true;
native({ sessionId: 'service-one', listenedMs: 70000, state: 'paused' });
assert.ok(Math.abs(context.state.minutes - nativeAt - 1) < 0.0001, 'background listening is recovered from native elapsed time');
native({ sessionId: 'service-two', listenedMs: 3000, state: 'paused' });
assert.equal(context.state.nativeReadingClock.sessionId, 'service-two');
const beforeRecovery = context.state.minutes;
context.window.EchoApp.ttsListeningClock = () => JSON.stringify({ sessionId: 'service-two', listenedMs: 63000 });
context.document.hidden = false; context.playbackActive = false; tick();
assert.ok(Math.abs(context.state.minutes - beforeRecovery - 1) < 0.0001, 'persisted native clock recovers listening after the completed service was recreated');
assert.ok(saved > 0, 'reading progress is persisted');
const format = context.window.formatReadingTime;
assert.equal(format(0), '0m'); assert.equal(format(0.5), '30s'); assert.equal(format(7), '7m'); assert.equal(format(65), '1h 5m');
assert.equal(format(-1), '0m');
console.log('Reading-time tests passed: real elapsed reading/narration, pause/hidden guards, native background totals, duplicate/stale snapshots, persistence and minute labels.');
